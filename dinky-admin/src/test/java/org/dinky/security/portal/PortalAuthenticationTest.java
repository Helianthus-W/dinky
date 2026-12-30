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

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.dinky.configure.AppConfig;
import org.dinky.configure.SaTokenConfigure;
import org.dinky.context.TenantContextHolder;
import org.dinky.data.dto.UserDTO;
import org.dinky.data.model.rbac.Menu;
import org.dinky.data.model.rbac.Role;
import org.dinky.data.model.rbac.RoleMenu;
import org.dinky.data.model.rbac.Tenant;
import org.dinky.data.model.rbac.User;
import org.dinky.data.model.rbac.UserRole;
import org.dinky.data.model.rbac.UserTenant;
import org.dinky.mapper.MenuMapper;
import org.dinky.mapper.RoleMapper;
import org.dinky.mapper.RoleMenuMapper;
import org.dinky.mapper.TaskMapper;
import org.dinky.mapper.TenantMapper;
import org.dinky.mapper.UserMapper;
import org.dinky.mapper.UserRoleMapper;
import org.dinky.mapper.UserTenantMapper;
import org.dinky.security.PermissionService;

import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import javax.servlet.http.Cookie;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import javax.websocket.ClientEndpointConfig;
import javax.websocket.ContainerProvider;
import javax.websocket.DeploymentException;
import javax.websocket.Endpoint;
import javax.websocket.EndpointConfig;
import javax.websocket.MessageHandler;
import javax.websocket.Session;
import javax.websocket.WebSocketContainer;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;

import cn.dev33.satoken.SaManager;
import cn.dev33.satoken.annotation.SaCheckLogin;
import cn.dev33.satoken.annotation.SaCheckPermission;
import cn.dev33.satoken.dao.SaTokenDaoDefaultImpl;
import cn.dev33.satoken.exception.NotPermissionException;
import cn.dev33.satoken.spring.SaTokenContextForSpring;
import cn.dev33.satoken.stp.StpLogic;
import cn.dev33.satoken.stp.StpUtil;

public class PortalAuthenticationTest {
    private HttpServer upstream;
    private PortalProperties properties;
    private PortalIdentityClient identities;
    private PortalUserProvisioningService provisioning;
    private PortalSessionBridge bridge;
    private PortalAuthenticationFilter filter;
    private final ObjectMapper json = new ObjectMapper();
    private final List<User> records = new CopyOnWriteArrayList<>();
    private final AtomicInteger inserts = new AtomicInteger();
    private final AtomicReference<String> reply = new AtomicReference<>();
    private final AtomicInteger responseStatus = new AtomicInteger(200);
    private final AtomicInteger queries = new AtomicInteger();
    private final AtomicReference<String> permissionReply = new AtomicReference<>(
            "{\"code\":\"000000\",\"data\":[{\"id\":\"dinky-realtime\",\"checked\":true,\"authStatus\":0,\"children\":[{\"id\":\"dinky-menu-5\",\"checked\":true,\"authStatus\":0}]}]}");
    private final AtomicInteger capturedId = new AtomicInteger();
    private final AtomicReference<String> cookieSent = new AtomicReference<>();
    private final AtomicReference<String> permissionForm = new AtomicReference<>();
    private StpLogic previous;
    private cn.dev33.satoken.dao.SaTokenDao previousDao;
    private cn.dev33.satoken.context.SaTokenContext previousContext;
    private cn.dev33.satoken.stp.StpInterface previousPermissions;

    @Before
    public void setup() throws Exception {
        reply.set("{\"code\":\"000000\",\"data\":{\"id\":\"9001\",\"name\":\"alice\",\"type\":3,\"status\":0}}");
        upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        upstream.createContext("/identity", exchange -> {
            queries.incrementAndGet();
            cookieSent.set(exchange.getRequestHeaders().getFirst("Cookie"));
            byte[] bytes = reply.get().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(responseStatus.get(), bytes.length);
            try (OutputStream stream = exchange.getResponseBody()) {
                stream.write(bytes);
            }
        });
        upstream.start();
        properties = new PortalProperties();
        properties.setType("PORTAL");
        properties
                .getPortal()
                .setValidateUrl("http://127.0.0.1:" + upstream.getAddress().getPort() + "/identity");
        properties
                .getPortal()
                .setPermissionsUrl("http://127.0.0.1:" + upstream.getAddress().getPort() + "/permissions");
        upstream.createContext("/permissions", exchange -> {
            try (java.util.Scanner form =
                    new java.util.Scanner(exchange.getRequestBody(), "UTF-8").useDelimiter("\\A")) {
                permissionForm.set(form.hasNext() ? form.next() : "");
            }
            byte[] body = permissionReply.get().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        });
        properties.getPortal().setCacheTtlSeconds(0);
        properties.validate();
        identities = new PortalIdentityClient(properties, json);
        bridge = new PortalSessionBridge();
        UserMapper users = mapper(UserMapper.class, (method, args) -> {
            if (method.equals("findPortalAccounts")) {
                List<User> found = new ArrayList<>();
                for (User user : records) if (user.getUsername().equalsIgnoreCase((String) args[0])) found.add(user);
                return found;
            }
            if (method.equals("insert")) {
                User user = (User) args[0];
                user.setId(100 + inserts.incrementAndGet());
                records.add(user);
                return 1;
            }
            throw new AssertionError("Unexpected UserMapper call: " + method);
        });
        UserTenantMapper members = mapper(UserTenantMapper.class, (method, args) -> {
            UserTenant one = new UserTenant();
            one.setUserId((Integer) args[0]);
            one.setTenantId(11);
            UserTenant two = new UserTenant();
            two.setUserId((Integer) args[0]);
            two.setTenantId(12);
            return Arrays.asList(one, two);
        });
        TenantMapper tenants = mapper(TenantMapper.class, (method, args) -> {
            Tenant tenant = new Tenant();
            tenant.setId((Integer) args[0]);
            tenant.setTenantCode("tenant" + args[0]);
            tenant.setIsDelete(false);
            return tenant;
        });
        UserRoleMapper links = mapper(UserRoleMapper.class, (method, args) -> {
            UserRole one = new UserRole();
            one.setRoleId(21);
            UserRole two = new UserRole();
            two.setRoleId(22);
            return Arrays.asList(one, two);
        });
        RoleMapper roles = mapper(RoleMapper.class, (method, args) -> {
            Role role = new Role();
            role.setId((Integer) args[0]);
            role.setTenantId(role.getId() == 21 ? 11 : 12);
            role.setRoleCode("member");
            role.setIsDelete(false);
            return role;
        });
        RoleMenuMapper roleMenus = mapper(RoleMenuMapper.class, (method, args) -> {
            RoleMenu link = new RoleMenu();
            link.setMenuId(31);
            return Collections.singletonList(link);
        });
        MenuMapper menus = mapper(MenuMapper.class, (method, args) -> {
            Menu menu = new Menu();
            menu.setId(31);
            menu.setType("C");
            menu.setPerms("task:read");
            menu.setPath("/datastudio");
            return Collections.singletonList(menu);
        });
        PlatformTransactionManager manager = new AbstractPlatformTransactionManager() {
            protected Object doGetTransaction() {
                return new Object();
            }

            protected void doBegin(Object tx, TransactionDefinition definition) {}

            protected void doCommit(DefaultTransactionStatus status) {}

            protected void doRollback(DefaultTransactionStatus status) {}
        };
        provisioning = new PortalUserProvisioningService(users, members, tenants, new PortalMenuCatalog(), manager);
        previous = StpUtil.getStpLogic();
        previousDao = SaManager.getSaTokenDao();
        previousContext = SaManager.getSaTokenContext();
        previousPermissions = SaManager.getStpInterface();
        SaTokenConfigure config = new SaTokenConfigure();
        Field field = SaTokenConfigure.class.getDeclaredField("portalProperties");
        field.setAccessible(true);
        field.set(config, properties);
        StpUtil.setStpLogic(config.getStpLogicJwt());
        SaManager.setSaTokenDao(new SaTokenDaoDefaultImpl());
        SaManager.setSaTokenContext(new SaTokenContextForSpring());
        SaManager.setStpInterface(new PermissionService());
        filter = new PortalAuthenticationFilter(properties, identities, provisioning, bridge, json);
    }

    @After
    public void teardown() {
        upstream.stop(0);
        SaManager.getSaTokenDao().destroy();
        TenantContextHolder.clear();
        org.springframework.web.context.request.RequestContextHolder.resetRequestAttributes();
        StpUtil.setStpLogic(previous);
        SaManager.setSaTokenDao(previousDao);
        SaManager.setSaTokenContext(previousContext);
        SaManager.setStpInterface(previousPermissions);
    }

    interface Invoke {
        Object call(String method, Object[] args) throws Throwable;
    }

    @SuppressWarnings("unchecked")
    static <T> T mapper(Class<T> type, Invoke invoke) {
        return (T) java.lang.reflect.Proxy.newProxyInstance(
                type.getClassLoader(), new Class<?>[] {type}, (p, m, a) -> invoke.call(m.getName(), a));
    }

    private MockHttpServletRequest request(String path, String method, String tenant) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setServletPath(path);
        request.setCookies(new Cookie("dlite_login_token", "fixture"), new Cookie("dinky-token", "forged"));
        request.addHeader("dinky-token", "forged");
        if (tenant != null) request.addHeader("X-Dinky-Tenant-Id", tenant);
        request.addHeader("X-Dinky-CSRF", bridge.csrf("fixture"));
        return request;
    }

    private MockHttpServletResponse execute(MockHttpServletRequest request, javax.servlet.FilterChain chain)
            throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, chain);
        return response;
    }

    private static HandlerInterceptor interceptor() {
        class Capture extends InterceptorRegistry {
            HandlerInterceptor value;

            public InterceptorRegistration addInterceptor(HandlerInterceptor candidate) {
                if (candidate instanceof cn.dev33.satoken.interceptor.SaInterceptor) value = candidate;
                return super.addInterceptor(candidate);
            }
        }
        Capture capture = new Capture();
        new AppConfig().addInterceptors(capture);
        return capture.value;
    }

    public static class Endpoint {
        @SaCheckLogin
        @SaCheckPermission("datastudio")
        public void read() {}

        @SaCheckLogin
        @SaCheckPermission("task:delete")
        public void denied() {}
    }

    @Test
    public void realFilterSuppliesIdentityAndScopedPermissionWithoutResponseCredential() throws Exception {
        MockHttpServletResponse response = execute(request("/api/current", "GET", "11"), (req, res) -> {
            assertTrue(StpUtil.isLogin());
            assertEquals(101, StpUtil.getLoginIdAsInt());
            UserDTO view = PortalRequestContext.current().getUser();
            assertEquals(Integer.valueOf(11), view.getCurrentTenant().getId());
            assertEquals(0, view.getRoleList().size());
            assertNull(view.getTokenInfo());
            assertNull(view.getUser().getPassword());
            try {
                assertTrue(interceptor()
                        .preHandle(
                                (HttpServletRequest) req,
                                (HttpServletResponse) res,
                                new HandlerMethod(new Endpoint(), "read")));
                try {
                    interceptor()
                            .preHandle(
                                    (HttpServletRequest) req,
                                    (HttpServletResponse) res,
                                    new HandlerMethod(new Endpoint(), "denied"));
                    fail("permission bypass");
                } catch (NotPermissionException expected) {
                }
            } catch (Exception failure) {
                throw new javax.servlet.ServletException(failure);
            }
            capturedId.set(StpUtil.getLoginIdAsInt());
        });
        assertEquals(200, response.getStatus());
        assertEquals(101, capturedId.get());
        assertNull(response.getHeader("dinky-token"));
        assertNull(response.getHeader("Set-Cookie"));
        assertNull(PortalRequestContext.current());
        assertNull(TenantContextHolder.get());
        assertEquals("dlite_login_token=fixture", cookieSent.get());
    }

    @Test
    public void missingPortalCannotUseClientToken() throws Exception {
        MockHttpServletRequest request = request("/api/current", "GET", "11");
        request.setCookies(new Cookie("dinky-token", "forged"));
        assertEquals(
                401, execute(request, (req, res) -> fail("unexpected handler")).getStatus());
    }

    @Test
    public void upstreamBusiness401OnHttp200IsUnauthorized() throws Exception {
        reply.set("{\"code\":\"401\"}");
        assertEquals(
                401,
                execute(request("/api/current", "GET", "11"), (r, s) -> fail()).getStatus());
    }

    @Test
    public void malformedSuccessIs502AndServerFailureIsNotLoginRedirect() throws Exception {
        reply.set("{\"code\":\"000000\"}");
        assertEquals(
                502,
                execute(request("/api/current", "GET", "11"), (r, s) -> fail()).getStatus());
        responseStatus.set(503);
        assertEquals(
                502,
                execute(request("/api/current", "GET", "11"), (r, s) -> fail()).getStatus());
    }

    @Test
    public void provisioningReusesOriginalAccountAndNeverWritesPassword() throws Exception {
        User user = new User();
        user.setId(77);
        user.setUsername("alice");
        user.setEnabled(true);
        user.setIsDelete(false);
        records.add(user);
        assertEquals(
                Integer.valueOf(77),
                provisioning.resolve(new PortalIdentity("1", "alice", 0)).getId());
        assertEquals(0, inserts.get());
        User created = provisioning.resolve(new PortalIdentity("2", "bob", 0));
        assertNull(created.getPassword());
        assertFalse(created.getSuperAdminFlag());
        assertEquals(2, created.getUserType());
    }

    @Test
    public void concurrentFirstRequestsCreateOnlyOneBusinessUser() throws Exception {
        ExecutorService executor = Executors.newFixedThreadPool(8);
        try {
            List<Future<User>> futures = new ArrayList<>();
            for (int i = 0; i < 24; i++)
                futures.add(executor.submit(() -> provisioning.resolve(new PortalIdentity("1", "alice", 3))));
            for (Future<User> future : futures)
                assertEquals(Integer.valueOf(101), future.get().getId());
            assertEquals(1, inserts.get());
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    public void caseDuplicateAndDeletedAccountsAreNotSilentlyClaimed() {
        User user = new User();
        user.setId(77);
        user.setUsername("Alice");
        user.setEnabled(true);
        user.setIsDelete(false);
        records.add(user);
        try {
            provisioning.resolve(new PortalIdentity("1", "alice", 3));
            fail();
        } catch (PortalFailure expected) {
            assertEquals(409, expected.getStatus().value());
        }
        user.setUsername("alice");
        user.setIsDelete(true);
        try {
            provisioning.resolve(new PortalIdentity("1", "alice", 3));
            fail();
        } catch (PortalFailure expected) {
            assertEquals(403, expected.getStatus().value());
        }
        records.add(user);
        try {
            provisioning.resolve(new PortalIdentity("1", "alice", 3));
            fail();
        } catch (PortalFailure expected) {
            assertEquals(409, expected.getStatus().value());
        }
    }

    @Test
    public void bootstrapWorksWithoutTenantAndBusinessDoesNot() throws Exception {
        MockHttpServletResponse bootstrap = execute(request("/api/portal/bootstrap", "GET", null), (req, res) -> {
            assertNotNull(PortalRequestContext.current());
            assertNull(PortalRequestContext.current().getUser().getCurrentTenant());
            assertNotNull(req.getAttribute("portal.csrf"));
        });
        assertEquals(200, bootstrap.getStatus());
        assertEquals(
                400,
                execute(request("/api/current", "GET", null), (r, s) -> fail()).getStatus());
        assertEquals(
                403,
                execute(request("/api/current", "GET", "99"), (r, s) -> fail()).getStatus());
    }

    @Test
    public void csrfRequiredAndNativeIdentityEndpointsBlocked() throws Exception {
        MockHttpServletRequest missingCsrf = request("/api/chooseTenant", "POST", "11");
        missingCsrf.removeHeader("X-Dinky-CSRF");
        missingCsrf.addParameter("tenantId", "11");
        assertEquals(403, execute(missingCsrf, (r, s) -> fail()).getStatus());
        MockHttpServletRequest valid = request("/api/chooseTenant", "POST", "11");
        valid.addParameter("tenantId", "11");
        valid.addHeader("X-Dinky-CSRF", bridge.csrf("fixture"));
        assertEquals(
                200,
                execute(valid, (r, s) -> assertEquals(Integer.valueOf(11), TenantContextHolder.get()))
                        .getStatus());
        assertEquals(
                403,
                execute(request("/api/user", "PUT", "11"), (r, s) -> fail()).getStatus());
        assertEquals(
                403,
                execute(request("/api/tokenInfo", "GET", "11"), (r, s) -> fail())
                        .getStatus());
        assertEquals(
                403,
                execute(request("/api/login", "POST", null), (r, s) -> fail()).getStatus());
    }

    @Test
    public void failedRequestClearsTenantIgnoreAndRequestContext() throws Exception {
        try {
            execute(request("/api/current", "GET", "11"), (r, s) -> {
                TenantContextHolder.ignoreTenant();
                throw new IOException("fixture");
            });
            fail();
        } catch (IOException expected) {
        }
        assertNull(TenantContextHolder.get());
        assertFalse(TenantContextHolder.isIgnoreTenant());
        assertNull(PortalRequestContext.current());
        execute(
                request("/api/current", "GET", "12"),
                (r, s) -> assertEquals(Integer.valueOf(12), TenantContextHolder.get()));
    }

    @Test
    public void revokedSessionCannotUseExistingBridgeState() throws Exception {
        assertEquals(
                200,
                execute(request("/api/current", "GET", "11"), (r, s) -> assertTrue(StpUtil.isLogin()))
                        .getStatus());
        reply.set("{\"code\":\"401\"}");
        assertEquals(
                401,
                execute(request("/api/current", "GET", "11"), (r, s) -> fail()).getStatus());
    }

    @Test
    public void conflictingCookiesAreRejectedWithoutFallingBack() {
        MockHttpServletRequest request = request("/api/current", "GET", "11");
        request.setCookies(
                new Cookie("dlite_login_token", "a"),
                new Cookie("dlite_login_token", "b"),
                new Cookie("lvfa_token", "valid"));
        try {
            identities.credential(request);
            fail();
        } catch (PortalFailure expected) {
            assertEquals(401, expected.getStatus().value());
        }
        assertEquals(0, queries.get());
    }

    @Test
    public void localRemainsDefaultAndPortalRejectsInvalidConfiguration() {
        PortalProperties defaults = new PortalProperties();
        defaults.validate();
        assertEquals("LOCAL", defaults.getType());
        assertFalse(defaults.isPortal());
        properties.getPortal().setCacheTtlSeconds(31);
        try {
            properties.validate();
            fail("unbounded identity cache accepted");
        } catch (IllegalArgumentException expected) {
        }
    }

    @Test
    public void portalGrantsIgnorePendingAndUncheckedNodes() throws Exception {
        java.util.Set<String> grants = new java.util.HashSet<>();
        PortalIdentityClient.collectGrants(
                json.readTree("["
                        + "{\"id\":\"dinky-menu-5\",\"checked\":true,\"authStatus\":0},"
                        + "{\"id\":\"dinky-menu-8\",\"checked\":true,\"authStatus\":1},"
                        + "{\"id\":\"dinky-platform-admin\",\"checked\":false,\"authStatus\":0},"
                        + "{\"id\":\"other-app\",\"checked\":true,\"authStatus\":0}]"),
                grants,
                0);
        assertEquals(Collections.singleton("dinky-menu-5"), grants);
    }

    @Test
    public void permissionLookupUsesAuthorizationProductNotSubsystemCode() {
        identities.resolve("fixture");
        assertEquals("systemCode=dlite", permissionForm.get());
        properties.getPortal().setPermissionSystemCode("custom-product");
        identities.resolve("fixture");
        assertEquals("systemCode=custom-product", permissionForm.get());
        properties.getPortal().setPermissionSystemCode("dlite&other=true");
        try {
            properties.validate();
            fail("Invalid product code was accepted");
        } catch (IllegalArgumentException expected) {
        }
    }

    @Test
    public void localAdministratorAndLocalRolesCannotBypassPortalRevocation() throws Exception {
        User admin = new User();
        admin.setId(1);
        admin.setUsername("alice");
        admin.setEnabled(true);
        admin.setIsDelete(false);
        admin.setSuperAdminFlag(true);
        records.add(admin);
        permissionReply.set("{\"code\":\"000000\",\"data\":[]}");
        MockHttpServletResponse response = execute(request("/api/current", "GET", "11"), (req, res) -> fail());
        assertEquals(403, response.getStatus());
    }

    private void uncheckedRealtimePermissions() {
        permissionReply.set("{\"code\":\"000000\",\"data\":[{\"id\":\"dinky-realtime\","
                + "\"checked\":false,\"authStatus\":2,\"children\":["
                + "{\"id\":\"dinky-menu-5\",\"checked\":false,\"authStatus\":2},"
                + "{\"id\":\"dinky-platform-admin\",\"checked\":false,\"authStatus\":2}]}]}");
    }

    @Test
    public void baseAdministratorCanReadApprovalAndEditWithoutCatalogEntry() throws Exception {
        uncheckedRealtimePermissions();
        reply.set("{\"code\":\"000000\",\"data\":{\"id\":\"1\",\"name\":\"alice\",\"type\":0}}");
        assertEquals(
                200,
                execute(request("/api/current", "GET", "11"), (req, res) -> {
                            UserDTO view = PortalRequestContext.current().getUser();
                            assertTrue(PortalConfigAuthorization.mayRead(view, "approval"));
                            assertTrue(PortalConfigAuthorization.mayRead(view, "env"));
                            PortalConfigAuthorization.checkWrite("sys.approval.settings.enableTaskSubmitReview");
                            assertEquals(
                                    Collections.singletonList(org.dinky.data.constant.BaseConstant.ALL_PERMISSION),
                                    new PermissionService()
                                            .getPermissionList(view.getUser().getId(), "login"));
                        })
                        .getStatus());
    }

    @Test
    public void editorBusinessStateDoesNotGrantConfigurationAdministration() throws Exception {
        assertEquals(
                200,
                execute(request("/api/sysConfig/getEditorRuntime", "GET", "11"), (req, res) -> {
                            Map<String, Boolean> runtime = new org.dinky.controller.SysConfigController(null)
                                    .getEditorRuntime()
                                    .getData();
                            assertEquals(Collections.singleton("enableTaskSubmitReview"), runtime.keySet());
                            assertNotNull(runtime.get("enableTaskSubmitReview"));
                            assertFalse(PortalConfigAuthorization.mayRead(
                                    PortalRequestContext.current().getUser(), "approval"));
                            try {
                                PortalConfigAuthorization.checkWrite("sys.approval.settings.enableTaskSubmitReview");
                                fail("Editor page granted configuration edit");
                            } catch (PortalFailure expected) {
                                assertEquals(403, expected.getStatus().value());
                            }
                        })
                        .getStatus());
    }

    @Test
    public void portalSuperAdministratorUsesVisibleFunctionsWithoutLocalRoles() throws Exception {
        uncheckedRealtimePermissions();
        reply.set("{\"code\":\"000000\",\"data\":{\"id\":\"1\",\"name\":\"alice\",\"type\":0,\"status\":0}}");
        assertEquals(
                200,
                execute(request("/api/portal/bootstrap", "GET", null), (req, res) -> {})
                        .getStatus());
        assertEquals(
                200,
                execute(request("/api/current", "GET", "11"), (req, res) -> {
                            UserDTO view = PortalRequestContext.current().getUser();
                            assertTrue(view.getRoleList().isEmpty());
                            assertEquals(Integer.valueOf(101), view.getUser().getId());
                            assertTrue(view.getUser().getSuperAdminFlag());
                            assertEquals(1, view.getMenuList().size());
                            assertEquals(
                                    "/datastudio", view.getMenuList().get(0).getPath());
                        })
                        .getStatus());
        assertEquals(
                403,
                execute(request("/api/current", "GET", "99"), (req, res) -> fail())
                        .getStatus());
    }

    @Test
    public void portalAdministratorTypeOneFollowsTheSameBaseMenuRule() {
        uncheckedRealtimePermissions();
        reply.set("{\"code\":\"000000\",\"data\":{\"id\":\"9\",\"name\":\"operator\",\"type\":1}}");
        assertTrue(identities.resolve("fixture").getGrantedCodes().contains("dinky-menu-5"));
    }

    @Test
    public void ordinarySuperadminNameAndTenantOwnerDoNotInheritAdministratorAccess() throws Exception {
        uncheckedRealtimePermissions();
        for (int type : new int[] {2, 3}) {
            reply.set("{\"code\":\"000000\",\"data\":{\"id\":\"1\",\"name\":\"superadmin\",\"type\":" + type + "}}");
            assertTrue(identities.resolve("fixture").getGrantedCodes().isEmpty());
            assertEquals(
                    403,
                    execute(request("/api/portal/bootstrap", "GET", null), (req, res) -> fail())
                            .getStatus());
        }
    }

    @Test
    public void administratorDoesNotInventMissingFunctionsOrGrantOutsideRealtimeBranch() {
        reply.set("{\"code\":\"000000\",\"data\":{\"id\":\"1\",\"name\":\"alice\",\"type\":0}}");
        permissionReply.set("{\"code\":\"000000\",\"data\":[{\"id\":\"other-product\",\"children\":["
                + "{\"id\":\"dinky-menu-5\",\"checked\":false,\"authStatus\":2}]}]}");
        assertTrue(identities.resolve("fixture").getGrantedCodes().isEmpty());
        uncheckedRealtimePermissions();
        PortalIdentity identity = identities.resolve("fixture");
        assertFalse(identity.getGrantedCodes().contains("dinky-menu-24"));
        permissionReply.set("{\"code\":\"000000\",\"data\":null}");
        try {
            identities.resolve("fixture");
            fail("Administrator bypassed failed permission lookup");
        } catch (PortalFailure expected) {
            assertEquals(502, expected.getStatus().value());
        }
    }

    @Test
    public void pageGrantDoesNotImplyButtonOrInstanceAdministrator() throws Exception {
        execute(request("/api/current", "GET", "11"), (req, res) -> {
            UserDTO view = PortalRequestContext.current().getUser();
            assertTrue(view.getRoleList().isEmpty());
            assertFalse(view.getUser().getSuperAdminFlag());
            assertEquals(1, view.getMenuList().size());
            assertEquals("datastudio", view.getMenuList().get(0).getPerms());
            assertEquals(
                    Collections.singletonList("datastudio"),
                    new PermissionService().getPermissionList(view.getUser().getId(), "login"));
        });
        MockHttpServletRequest config = request("/api/sysConfig/getConfigByType", "GET", "11");
        config.setParameter("type", "dolphinscheduler");
        assertEquals(403, execute(config, (req, res) -> fail()).getStatus());
    }

    @Test
    public void configurationReadAndWriteUseSeparatePortalGrants() throws Exception {
        java.util.Set<String> grants =
                new java.util.HashSet<>(Arrays.asList("dinky-realtime", "dinky-menu-24", "dinky-menu-125"));
        UserDTO view = provisioning.view(
                provisioning.resolve(new PortalIdentity("1", "alice", 3)),
                11,
                new PortalIdentity("1", "alice", 3, grants));
        assertTrue(PortalConfigAuthorization.mayRead(view, "dolphinscheduler"));
        assertFalse(PortalConfigAuthorization.mayRead(view, "resource"));
        assertFalse(PortalConfigAuthorization.has(view, "settings:globalsetting:ds:edit"));
        grants.add("dinky-menu-132");
        UserDTO editable = provisioning.view(view.getUser(), 11, new PortalIdentity("1", "alice", 3, grants));
        assertTrue(PortalConfigAuthorization.has(editable, "settings:globalsetting:ds:edit"));
        assertEquals(
                "settings:globalsetting:ds", PortalConfigAuthorization.permission("sys.dolphinscheduler.settings.url"));
    }

    @Test
    public void permissionServiceOutageNeverUsesLocalRoleFallback() throws Exception {
        permissionReply.set("{\"code\":\"000000\",\"data\":null}");
        assertEquals(
                502,
                execute(request("/api/current", "GET", "11"), (req, res) -> fail())
                        .getStatus());
    }

    @Test
    public void missingPortalPageGrantRejectsDirectApiRequests() throws Exception {
        assertEquals(
                403,
                execute(request("/api/dashboard/list", "GET", "11"), (req, res) -> fail())
                        .getStatus());
        assertEquals(
                200,
                execute(request("/api/task/list", "GET", "11"), (req, res) -> {})
                        .getStatus());
    }

    @Test
    public void websocketAuthenticationUsesRevocablePortalGrants() {
        PortalConnectionService connections =
                new PortalConnectionService(identities, provisioning, properties, null, json);
        assertNotNull(connections.authenticate("fixture", 11));
        permissionReply.set("{\"code\":\"000000\",\"data\":[]}");
        try {
            connections.authenticate("fixture", 11);
            fail("revoked Portal grant was accepted by WebSocket authentication");
        } catch (PortalFailure expected) {
            assertEquals(403, expected.getStatus().value());
        }
    }

    @Test
    public void portalConfigurationAssemblesWithoutNativeTokenBeans() {
        org.springframework.context.annotation.AnnotationConfigApplicationContext context =
                new org.springframework.context.annotation.AnnotationConfigApplicationContext();
        context.getEnvironment()
                .getPropertySources()
                .addFirst(new org.springframework.core.env.MapPropertySource(
                        "fixture", Collections.singletonMap("security.authentication.type", "PORTAL")));
        context.getBeanFactory().registerSingleton("properties", properties);
        context.getBeanFactory().registerSingleton("identities", identities);
        context.getBeanFactory().registerSingleton("provisioning", provisioning);
        context.getBeanFactory().registerSingleton("bridge", bridge);
        context.getBeanFactory().registerSingleton("json", json);
        TaskMapper tasks = mapper(TaskMapper.class, (name, args) -> Collections.emptyList());
        context.getBeanFactory()
                .registerSingleton(
                        "connections", new PortalConnectionService(identities, provisioning, properties, tasks, json));
        context.register(
                PortalConfiguration.class,
                org.dinky.service.impl.TokenService.class,
                org.dinky.controller.TokenController.class);
        try {
            context.refresh();
            assertTrue(context.getBean(cn.dev33.satoken.dao.SaTokenDao.class) instanceof SaTokenDaoDefaultImpl);
            assertTrue(context.getBeansOfType(org.dinky.service.impl.TokenService.class)
                    .isEmpty());
            assertTrue(context.getBeansOfType(org.dinky.controller.TokenController.class)
                    .isEmpty());
        } finally {
            context.close();
        }
    }

    @Test
    public void processHttpAndSocketRespectUserAndTenantOwnership() throws Exception {
        org.dinky.data.model.ProcessEntity owned = new org.dinky.data.model.ProcessEntity();
        owned.setPortalUserId(101);
        owned.setPortalTenantId(11);
        org.dinky.data.model.ProcessEntity foreign = new org.dinky.data.model.ProcessEntity();
        foreign.setPortalUserId(102);
        foreign.setPortalTenantId(11);
        Field field = org.dinky.context.ConsoleContextHolder.class.getDeclaredField("logProcess");
        field.setAccessible(true);
        @SuppressWarnings("unchecked")
        Map<String, org.dinky.data.model.ProcessEntity> processes = (Map<String, org.dinky.data.model.ProcessEntity>)
                field.get(org.dinky.context.ConsoleContextHolder.getInstances());
        processes.put("portal-test-owned", owned);
        processes.put("portal-test-foreign", foreign);
        try {
            execute(request("/api/process/getProcess", "GET", "11"), (req, res) -> {
                org.dinky.controller.ProcessController controller = new org.dinky.controller.ProcessController();
                assertEquals(
                        owned,
                        controller.getProcessByProcessName("portal-test-owned").getData());
                try {
                    controller.getProcessByProcessName("portal-test-foreign");
                    fail("foreign process visible");
                } catch (PortalFailure expected) {
                    assertEquals(403, expected.getStatus().value());
                }
            });
            TaskMapper tasks = mapper(TaskMapper.class, (name, args) -> Collections.emptyList());
            PortalConnectionService connections =
                    new PortalConnectionService(identities, provisioning, properties, tasks, json);
            java.util.concurrent.BlockingQueue<String> sent = new LinkedBlockingQueue<>();
            javax.websocket.RemoteEndpoint.Async remote =
                    mapper(javax.websocket.RemoteEndpoint.Async.class, (name, args) -> {
                        if (name.equals("sendText")) sent.offer((String) args[0]);
                        return null;
                    });
            PortalConnectionService.Actor actor = connections.authenticate("fixture", 11);
            Session session = mapper(Session.class, (name, args) -> {
                if (name.equals("getUserPrincipal")) return actor;
                if (name.equals("hashCode")) return 123;
                if (name.equals("equals")) return false;
                if (name.equals("isOpen")) return true;
                if (name.equals("getId")) return "fixture";
                if (name.equals("getAsyncRemote")) return remote;
                return null;
            });
            connections.open(session);
            connections.message(
                    session,
                    "{\"type\":\"SUBSCRIBE\",\"topics\":{\"PROCESS_CONSOLE\":[\"portal-test-owned\",\"portal-test-foreign\"]}}");
            com.fasterxml.jackson.databind.JsonNode data =
                    json.readTree(sent.poll(2, TimeUnit.SECONDS)).path("data");
            assertTrue(data.has("portal-test-owned"));
            assertFalse(data.has("portal-test-foreign"));
            connections.remove(session);
        } finally {
            processes.remove("portal-test-owned");
            processes.remove("portal-test-foreign");
        }
    }

    @Test
    public void crossOriginWritesAndGetProcessMutationRequireCsrf() throws Exception {
        MockHttpServletRequest request = request("/api/chooseTenant", "POST", "11");
        request.addParameter("tenantId", "11");
        request.addHeader("X-Dinky-CSRF", bridge.csrf("fixture"));
        request.addHeader("Origin", "https://foreign.example");
        assertEquals(403, execute(request, (r, s) -> fail()).getStatus());
        for (String path :
                Arrays.asList("/api/process/killProcess", "/api/task/submitTask", "/api/task/cancel", "/api/current")) {
            MockHttpServletRequest missing = request(path, "GET", "11");
            missing.removeHeader("X-Dinky-CSRF");
            assertEquals(403, execute(missing, (r, s) -> fail()).getStatus());
        }
    }

    @Test
    public void realWebSocketUsesProductionHandshakeAndRejectsRevokedCookie() throws Exception {
        properties.getPortal().setPublicOrigin("http://p0.test");
        TaskMapper tasks = mapper(TaskMapper.class, (name, args) -> Collections.emptyList());
        PortalConnectionService connections =
                new PortalConnectionService(identities, provisioning, properties, tasks, json);
        org.springframework.context.support.GenericApplicationContext context =
                new org.springframework.context.support.GenericApplicationContext();
        context.getBeanFactory().registerSingleton("portalConnectionService", connections);
        context.getBeanFactory().registerSingleton("portalProperties", properties);
        context.refresh();
        new cn.hutool.extra.spring.SpringUtil().setApplicationContext(context);
        io.undertow.servlet.api.DeploymentInfo info = io.undertow.servlet.Servlets.deployment()
                .setClassLoader(getClass().getClassLoader())
                .setContextPath("/")
                .setDeploymentName("portal-production-ws-test")
                .addFilter(io.undertow.servlet.Servlets.filter(
                        "portal",
                        PortalAuthenticationFilter.class,
                        new io.undertow.servlet.util.ImmediateInstanceFactory<>(filter)))
                .addFilterUrlMapping("portal", "/*", javax.servlet.DispatcherType.REQUEST)
                .addServletContextAttribute(
                        io.undertow.websockets.jsr.WebSocketDeploymentInfo.ATTRIBUTE_NAME,
                        new io.undertow.websockets.jsr.WebSocketDeploymentInfo()
                                .addEndpoint(PortalGlobalWebSocket.class));
        new PortalConfiguration()
                .portalConnectionFence(connections, properties, identities)
                .customize(info);
        io.undertow.servlet.api.DeploymentManager deployment =
                io.undertow.servlet.Servlets.defaultContainer().addDeployment(info);
        deployment.deploy();
        io.undertow.Undertow server = io.undertow.Undertow.builder()
                .addHttpListener(0, "127.0.0.1")
                .setIoThreads(1)
                .setWorkerThreads(2)
                .setHandler(deployment.start())
                .build();
        WebSocketContainer client = ContainerProvider.getWebSocketContainer();
        Session session = null;
        try {
            server.start();
            int port = ((InetSocketAddress) server.getListenerInfo().get(0).getAddress()).getPort();
            URI uri = URI.create("ws://127.0.0.1:" + port + "/api/ws/portal/global?tenantId=11");
            BlockingQueue<String> received = new LinkedBlockingQueue<>();
            java.util.concurrent.CountDownLatch closed = new java.util.concurrent.CountDownLatch(1);
            javax.websocket.Endpoint endpoint = new javax.websocket.Endpoint() {
                public void onOpen(Session value, EndpointConfig config) {
                    value.addMessageHandler(String.class, (MessageHandler.Whole<String>) received::offer);
                }

                public void onClose(Session value, javax.websocket.CloseReason reason) {
                    closed.countDown();
                }
            };
            ClientEndpointConfig config = ClientEndpointConfig.Builder.create()
                    .configurator(new ClientEndpointConfig.Configurator() {
                        public void beforeRequest(Map<String, List<String>> headers) {
                            headers.put("Cookie", Collections.singletonList("dlite_login_token=fixture"));
                            headers.put("Origin", Collections.singletonList("http://p0.test"));
                        }
                    })
                    .build();
            try {
                client.connectToServer(
                        endpoint, config, URI.create(uri.toString().replace("tenantId=11", "tenantId=99")));
                fail("foreign tenant accepted");
            } catch (DeploymentException expected) {
            }
            try {
                client.connectToServer(
                        endpoint,
                        config,
                        URI.create(uri.toString().replace("/portal/global?tenantId=11", "/global/forged")));
                fail("legacy websocket accepted");
            } catch (DeploymentException expected) {
            }
            session = client.connectToServer(endpoint, config, uri);
            session.getBasicRemote().sendText("{\"type\":\"PING\"}");
            assertEquals(
                    "PONG",
                    json.readTree(received.poll(5, TimeUnit.SECONDS))
                            .path("type")
                            .asText());
            reply.set("{\"code\":\"401\"}");
            try {
                client.connectToServer(endpoint, config, uri);
                fail("revoked credential accepted");
            } catch (DeploymentException expected) {
            }
            connections.revoke("fixture");
            assertTrue("existing socket was not closed", closed.await(3, TimeUnit.SECONDS));
        } finally {
            if (session != null && session.isOpen()) session.close();
            if (client instanceof java.io.Closeable) ((java.io.Closeable) client).close();
            server.stop();
            deployment.stop();
            deployment.undeploy();
            context.close();
        }
    }
}
