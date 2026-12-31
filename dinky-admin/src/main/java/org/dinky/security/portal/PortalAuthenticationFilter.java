/*
 *
 *  Licensed to the Apache Software Foundation (ASF) under one or more
 *  contributor license agreements.  See the NOTICE file distributed with
 *  this work for additional information regarding copyright ownership.
 *  The ASF licenses this file to You under the Apache License, Version 2.0
 *  (the "License"); you may not use this file except in compliance with
 *  the License.  You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 *  Unless required by applicable law or agreed to in writing, software
 *  distributed under the License is distributed on an "AS IS" BASIS,
 *  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *  See the License for the specific language governing permissions and
 *  limitations under the License.
 *
 */

package org.dinky.security.portal;

import org.dinky.context.TenantContextHolder;
import org.dinky.data.dto.UserDTO;
import org.dinky.data.model.rbac.User;
import org.dinky.data.result.Result;

import java.io.IOException;
import java.net.URI;
import java.util.Collections;

import javax.servlet.FilterChain;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import org.springframework.http.HttpStatus;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.filter.OncePerRequestFilter;

import com.fasterxml.jackson.databind.ObjectMapper;

public class PortalAuthenticationFilter extends OncePerRequestFilter {
    private final PortalProperties properties;
    private final PortalIdentityClient identities;
    private final PortalUserProvisioningService users;
    private final PortalSessionBridge bridge;
    private final ObjectMapper json;
    private PortalConnectionService connections;
    private PortalSqlGatewayService terminals;

    public void setTerminals(PortalSqlGatewayService terminals) {
        this.terminals = terminals;
    }

    public void setConnections(PortalConnectionService connections) {
        this.connections = connections;
    }

    public PortalAuthenticationFilter(
            PortalProperties properties,
            PortalIdentityClient identities,
            PortalUserProvisioningService users,
            PortalSessionBridge bridge,
            ObjectMapper json) {
        this.properties = properties;
        this.identities = identities;
        this.users = users;
        this.bridge = bridge;
        this.json = json;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        if (("/api/ws/portal/global".equals(path) || "/api/ws/portal/sql-gateway".equals(path))
                && request.getUserPrincipal() instanceof PortalConnectionService.Actor) {
            chain.doFilter(request, response);
            return;
        }
        if ("/api/auth/mode".equals(path) && "GET".equals(request.getMethod())) {
            chain.doFilter(request, response);
            return;
        }
        if (isStatic(path) && "GET".equals(request.getMethod())) {
            chain.doFilter(request, response);
            return;
        }
        RequestAttributes previous = RequestContextHolder.getRequestAttributes();
        ServletRequestAttributes attributes = new ServletRequestAttributes(request, response);
        RequestContextHolder.setRequestAttributes(attributes);
        TenantContextHolder.clear();
        response.setHeader("Cache-Control", "no-store");
        try {
            if (path.contains(";") || path.contains("%") || path.contains("//") || path.contains(".."))
                throw new PortalFailure(HttpStatus.BAD_REQUEST, "Invalid request path");
            if (path.startsWith("/api/ws/"))
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Legacy WebSocket disabled in PORTAL mode");
            if (!path.startsWith("/api/")) throw new PortalFailure(HttpStatus.FORBIDDEN, "Unsupported PORTAL endpoint");
            String credential = identities.credential(request);
            PortalIdentity identity = identities.resolve(credential);
            User user = users.resolve(identity);
            if (!identity.getGrantedCodes().contains("dinky-realtime"))
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal realtime access required");
            if (blocked(path, request.getMethod()))
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Identity is managed by the base Portal");
            boolean bootstrap = "/api/portal/bootstrap".equals(path);
            boolean logout = "/api/outLogin".equals(path);
            boolean choosing = "/api/chooseTenant".equals(path);
            String selected = choosing ? request.getParameter("tenantId") : request.getHeader("X-Dinky-Tenant-Id");
            Integer tenant = bootstrap || logout ? null : tenantId(selected);
            UserDTO view = users.view(user, tenant, identity);
            if ((path.startsWith("/api/system/") || path.startsWith("/api/monitor/"))
                    && !Boolean.TRUE.equals(view.getUser().getSuperAdminFlag()))
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Dinky administrator required");
            if (path.startsWith("/api/sysConfig/")) PortalConfigAuthorization.check(request, view);
            request.setAttribute(PortalRequestContext.ATTRIBUTE, new PortalRequestContext(identity, view));
            String csrf = bridge.csrf(credential);
            request.setAttribute("portal.csrf", csrf);
            // Some native business mutations use GET; protect every business request.
            if (!bootstrap) {
                checkOrigin(request);
                if (!csrf.equals(request.getHeader("X-Dinky-CSRF")))
                    throw new PortalFailure(HttpStatus.FORBIDDEN, "Refresh Dinky page: CSRF validation failed");
            }
            if (!bootstrap && !logout && view.getMenuList().stream().noneMatch(menu -> "C".equals(menu.getType())))
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Dinky access has not been provisioned");
            PortalEndpointAuthorization.check(request, view);
            bridge.bind(credential, user.getId(), tenant);
            if (choosing && terminals != null) terminals.revoke(credential);
            if (logout) {
                if (connections != null) connections.revoke(credential);
                if (terminals != null) terminals.revoke(credential);
                bridge.invalidate(credential);
                identities.invalidate(credential);
                write(
                        response,
                        200,
                        Result.succeed(Collections.singletonMap(
                                "loginEntry", properties.getPortal().getLoginEntry())));
                return;
            }
            chain.doFilter(request, response);
        } catch (PortalFailure failure) {
            write(
                    response,
                    failure.getStatus().value(),
                    Result.of(null, failure.getStatus().value(), failure.getMessage()));
        } finally {
            request.removeAttribute(PortalRequestContext.ATTRIBUTE);
            TenantContextHolder.clear();
            attributes.requestCompleted();
            RequestContextHolder.setRequestAttributes(previous);
        }
    }

    private static Integer tenantId(String value) {
        try {
            int tenant = Integer.parseInt(value);
            if (tenant <= 0) throw new NumberFormatException();
            return tenant;
        } catch (RuntimeException invalid) {
            throw new PortalFailure(HttpStatus.BAD_REQUEST, "Select a Dinky tenant");
        }
    }

    private void checkOrigin(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        if (origin == null) return; // Session-bound CSRF header is still mandatory.
        String expected = properties.getPortal().getPublicOrigin();
        if (expected.isEmpty()) expected = request.getScheme() + "://" + request.getHeader("Host");
        try {
            if (!URI.create(expected).equals(URI.create(origin)))
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Cross-origin request rejected");
        } catch (IllegalArgumentException invalid) {
            throw new PortalFailure(HttpStatus.FORBIDDEN, "Invalid Origin");
        }
    }

    private static boolean blocked(String path, String method) {
        return path.equals("/api/login")
                || path.startsWith("/api/token")
                || path.startsWith("/api/ldap")
                || path.startsWith("/api/role")
                || path.startsWith("/api/menu")
                || path.startsWith("/openapi/")
                || path.equals("/api/git/build-step-logs")
                || path.startsWith("/api/printTable/")
                || path.startsWith("/api/flink/")
                || path.equals("/api/monitor/getJvmInfo")
                || path.equals("/api/sysConfig/setInitConfig")
                || (path.equals("/api/user") && "PUT".equals(method))
                || path.equals("/api/user/modifyPassword")
                || path.equals("/api/user/resetPassword")
                || path.equals("/api/user/delete")
                || path.equals("/api/user/recovery")
                || path.startsWith("/druid")
                || path.startsWith("/h2-console");
    }

    private static boolean isStatic(String path) {
        return path.equals("/")
                || path.equals("/index.html")
                || path.startsWith("/static/")
                || path.startsWith("/icons/")
                || path.startsWith("/imgs/")
                || path.matches("^/[^/]+\\.(js|css|map|png|ico|svg|woff2?|ttf|json)$");
    }

    private void write(HttpServletResponse response, int status, Object body) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        json.writeValue(response.getOutputStream(), body);
    }
}
