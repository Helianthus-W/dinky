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

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import com.fasterxml.jackson.databind.ObjectMapper;

import cn.dev33.satoken.dao.SaTokenDao;
import cn.dev33.satoken.dao.SaTokenDaoDefaultImpl;

@Configuration
@org.springframework.scheduling.annotation.EnableScheduling
@ConditionalOnProperty(name = "security.authentication.type", havingValue = "PORTAL")
public class PortalConfiguration {
    @Bean
    public org.springframework.boot.web.embedded.undertow.UndertowDeploymentInfoCustomizer portalConnectionFence(
            PortalConnectionService connections, PortalProperties properties, PortalIdentityClient identities) {
        return deployment -> deployment.addInnerHandlerChainWrapper(next -> exchange -> {
            if (!exchange.getRelativePath().startsWith("/api/ws/")) {
                next.handleRequest(exchange);
                return;
            }
            if (!"/api/ws/portal/global".equals(exchange.getRelativePath())
                    && !"/api/ws/portal/sql-gateway".equals(exchange.getRelativePath())) {
                exchange.setStatusCode(403);
                exchange.endExchange();
                return;
            }
            try {
                String origin = exchange.getRequestHeaders().getFirst("Origin");
                String allowed = properties.getPortal().getPublicOrigin();
                if (allowed.isEmpty()) allowed = exchange.getRequestScheme() + "://" + exchange.getHostAndPort();
                if (!allowed.equals(origin))
                    throw new PortalFailure(org.springframework.http.HttpStatus.FORBIDDEN, "Invalid Origin");
                java.util.Deque<String> selected = exchange.getQueryParameters().get("tenantId");
                if (selected == null || selected.size() != 1)
                    throw new PortalFailure(org.springframework.http.HttpStatus.BAD_REQUEST, "Select tenant");
                String raw = exchange.getRequestHeaders().getFirst("Cookie");
                String credential = identities.handshakeCredential(raw);
                PortalConnectionService.Actor actor =
                        connections.authenticate(credential, Integer.parseInt(selected.getFirst()));
                io.undertow.security.impl.SecurityContextImpl security =
                        new io.undertow.security.impl.SecurityContextImpl(exchange, null);
                security.authenticationComplete(
                        new io.undertow.security.idm.Account() {
                            public java.security.Principal getPrincipal() {
                                return actor;
                            }

                            public java.util.Set<String> getRoles() {
                                return java.util.Collections.singleton("portal");
                            }
                        },
                        "PORTAL",
                        false);
                exchange.setSecurityContext(security);
                next.handleRequest(exchange);
            } catch (PortalFailure failure) {
                exchange.setStatusCode(failure.getStatus().value());
                exchange.endExchange();
            } catch (Exception failure) {
                org.slf4j.LoggerFactory.getLogger(PortalConfiguration.class)
                        .warn(
                                "Portal WebSocket handshake failed: {} at {}",
                                failure.getClass().getSimpleName(),
                                java.util.Arrays.toString(failure.getStackTrace()));
                exchange.setStatusCode(503);
                exchange.endExchange();
            }
        });
    }

    @Bean
    public SaTokenDao portalTokenDao() {
        return new SaTokenDaoDefaultImpl();
    }

    @Bean
    public FilterRegistrationBean<PortalAuthenticationFilter> portalFilter(
            PortalProperties properties,
            PortalIdentityClient client,
            PortalUserProvisioningService users,
            PortalSessionBridge bridge,
            ObjectMapper json,
            PortalConnectionService connections,
            PortalSqlGatewayService terminals) {
        FilterRegistrationBean<PortalAuthenticationFilter> registration = new FilterRegistrationBean<>();
        PortalAuthenticationFilter filter = new PortalAuthenticationFilter(properties, client, users, bridge, json);
        filter.setConnections(connections);
        filter.setTerminals(terminals);
        registration.setFilter(filter);
        registration.setOrder(-90);
        registration.addUrlPatterns("/*");
        registration.setAsyncSupported(true);
        return registration;
    }
}
