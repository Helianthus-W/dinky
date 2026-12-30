/* Licensed to the Apache Software Foundation (ASF) under one or more
 * contributor license agreements. See the NOTICE file distributed with
 * this work for additional information regarding copyright ownership.
 * The ASF licenses this file to You under the Apache License, Version 2.0
 * (the "License"); you may not use this file except in compliance with
 * the License. You may obtain a copy of the License at
 * http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import cn.dev33.satoken.SaManager;
import cn.dev33.satoken.annotation.SaCheckLogin;
import cn.dev33.satoken.annotation.SaCheckPermission;
import cn.dev33.satoken.config.SaTokenConfig;
import cn.dev33.satoken.exception.NotLoginException;
import cn.dev33.satoken.exception.NotPermissionException;
import cn.dev33.satoken.interceptor.SaInterceptor;
import cn.dev33.satoken.spring.SaTokenContextForSpring;
import cn.dev33.satoken.stp.SaLoginModel;
import cn.dev33.satoken.stp.StpInterface;
import cn.dev33.satoken.stp.StpLogic;
import cn.dev33.satoken.stp.StpUtil;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import io.undertow.Undertow;
import io.undertow.security.idm.Account;
import io.undertow.security.impl.SecurityContextImpl;
import io.undertow.server.HttpHandler;
import io.undertow.server.HttpServerExchange;
import io.undertow.servlet.Servlets;
import io.undertow.servlet.api.DeploymentInfo;
import io.undertow.servlet.api.DeploymentManager;
import io.undertow.util.Headers;
import io.undertow.websockets.jsr.WebSocketDeploymentInfo;
import org.dinky.configure.AppConfig;
import org.dinky.configure.SaTokenConfigure;
import org.dinky.context.TenantContextHolder;
import org.dinky.mapper.TokenMapper;
import org.dinky.service.impl.TokenService;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.*;

import javax.servlet.*;
import javax.servlet.http.*;
import javax.websocket.*;
import javax.websocket.server.ServerEndpoint;
import java.io.*;
import java.lang.reflect.Proxy;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.Principal;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** Isolated executable P0 harness. Fixture identities are not real Portal credentials. */
public class PortalP0 {
    static final ObjectMapper JSON = new ObjectMapper();
    static final Map<String, Integer> USERS = new ConcurrentHashMap<>();
    static final Map<String, String> INTERNAL = new ConcurrentHashMap<>();
    static final ThreadLocal<String> PROJECT = new ThreadLocal<>();
    static final List<String> RESULTS = new ArrayList<>();
    static final AtomicInteger LEAKS = new AtomicInteger();
    static final AtomicInteger DB_DELETES = new AtomicInteger();
    static final AtomicInteger DB_READS = new AtomicInteger();
    static final HttpClient CLIENT = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    static String upstream;
    static String base;
    static StpLogic logic;
    static TokenService dao;
    static int passed;

    public static void main(String[] args) throws Exception {
        Path output = Paths.get(args[0]);
        HttpServer fixtures = null;
        Undertow server = null;
        DeploymentManager deployment = null;
        try {
            USERS.put("fixture-alice-a", 101);
            USERS.put("fixture-alice-b", 101);
            USERS.put("fixture-bob-b", 202);
            fixtures = startFixtures();
            configureSaToken();
            AnnotationConfigWebApplicationContext context = new AnnotationConfigWebApplicationContext();
            context.register(Mvc.class, ProbeController.class, ProbeErrors.class);
            DeploymentInfo info = Servlets.deployment().setClassLoader(PortalP0.class.getClassLoader())
                    .setContextPath("/").setDeploymentName("portal-p0")
                    .addServlet(Servlets.servlet("mvc", DispatcherServlet.class, () -> new io.undertow.servlet.util.ImmediateInstanceHandle<>(new DispatcherServlet(context)))
                            .setLoadOnStartup(1).addMapping("/"))
                    .addFilter(Servlets.filter("portal", BridgeFilter.class))
                    .addFilterUrlMapping("portal", "/api/*", DispatcherType.REQUEST)
                    .addInnerHandlerChainWrapper(handler -> exchange -> handle(exchange, handler))
                    .addServletContextAttribute(WebSocketDeploymentInfo.ATTRIBUTE_NAME,
                            new WebSocketDeploymentInfo().addEndpoint(ProbeSocket.class));
            deployment = Servlets.defaultContainer().addDeployment(info);
            deployment.deploy();
            HttpHandler servlet = deployment.start();
            server = Undertow.builder().addHttpListener(0, "127.0.0.1").setIoThreads(2).setWorkerThreads(4)
                    .setHandler(exchange -> {
                        if (exchange.isInIoThread()) { exchange.dispatch(servlet); }
                        else { servlet.handleRequest(exchange); }
                    }).build();
            server.start();
            int port = ((InetSocketAddress) server.getListenerInfo().get(0).getAddress()).getPort();
            base = "http://127.0.0.1:" + port;
            runChecks();
            RESULTS.add("SUMMARY: " + passed + " checks passed; actual Portal/Base positive-session verification NOT RUN.");
        } catch (Throwable failure) {
            RESULTS.add("FAILED: " + failure);
            throw failure;
        } finally {
            if (server != null) server.stop();
            if (deployment != null) { deployment.stop(); deployment.undeploy(); }
            if (fixtures != null) fixtures.stop(0);
            if (dao != null) dao.destroy();
            Files.createDirectories(output);
            Files.write(output.resolve("results.txt"), RESULTS, StandardCharsets.UTF_8);
            for (String result : RESULTS) System.out.println(result);
        }
    }

    static void configureSaToken() {
        SaManager.setConfig(new SaTokenConfig().setTokenName("dinky-token").setIsPrint(false).setIsLog(false)
                .setIsConcurrent(true).setIsShare(false).setIsReadBody(false).setIsReadHeader(false)
                .setIsReadCookie(false).setIsWriteHeader(false).setDataRefreshPeriod(0));
        logic = new SaTokenConfigure().getStpLogicJwt();
        StpUtil.setStpLogic(logic);
        TokenMapper mapper = (TokenMapper) Proxy.newProxyInstance(PortalP0.class.getClassLoader(),
                new Class<?>[]{TokenMapper.class}, (proxy, method, args) -> {
                    if (method.getName().equals("delete")) { DB_DELETES.incrementAndGet(); return 0; }
                    if (method.getName().equals("selectList")) { DB_READS.incrementAndGet(); return Collections.emptyList(); }
                    throw new UnsupportedOperationException("Unexpected DB call: " + method.getName());
                });
        dao = new TokenService(mapper, logic, null);
        // SaManager invokes init automatically. The mapper fixture returns no old tokens or DB data.
        SaManager.setSaTokenDao(dao);
        SaManager.setSaTokenContext(new SaTokenContextForSpring());
        SaManager.setStpInterface(new StpInterface() {
            public List<String> getPermissionList(Object id, String type) {
                return "11".equals(PROJECT.get()) ? Arrays.asList("task:read", "task:edit") : Collections.singletonList("task:read");
            }
            public List<String> getRoleList(Object id, String type) { return Collections.singletonList("project-member"); }
        });
    }

    static HttpServer startFixtures() throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/identity", exchange -> {
            String credential = cookie(exchange.getRequestHeaders().getFirst("Cookie"));
            Integer user = USERS.get(credential);
            String response = user == null ? "{\"code\":\"401\"}" :
                    "{\"code\":\"000000\",\"data\":{\"id\":\"" + user + "\",\"type\":3,\"status\":0,\"tenantId\":\"7\",\"name\":\"fixture-user\"}}";
            byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream stream = exchange.getResponseBody()) { stream.write(bytes); }
        });
        server.createContext("/project", exchange -> {
            String credential = cookie(exchange.getRequestHeaders().getFirst("Cookie"));
            String project = exchange.getRequestURI().getQuery();
            boolean allowed = USERS.containsKey(credential) && ("12".equals(project) || ("11".equals(project) && USERS.get(credential) == 101));
            byte[] bytes = (allowed ? "{\"code\":\"000000\"}" : "{\"code\":\"403\"}").getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(allowed ? 200 : 403, bytes.length);
            try (OutputStream stream = exchange.getResponseBody()) { stream.write(bytes); }
        });
        server.start();
        upstream = "http://127.0.0.1:" + server.getAddress().getPort();
        return server;
    }

    static String cookie(String header) {
        if (header == null) return "";
        String value = "";
        for (String part : header.split(";")) {
            String[] pair = part.trim().split("=", 2);
            if (pair.length == 2 && pair[0].equals("dlite_login_token")) {
                if (!value.isEmpty()) return "";
                value = pair[1];
            }
        }
        return value;
    }

    static int validate(String credential, String project) throws Exception {
        HttpResponse<String> identity = CLIENT.send(HttpRequest.newBuilder(URI.create(upstream + "/identity"))
                .timeout(Duration.ofSeconds(3)).header("Cookie", "dlite_login_token=" + credential)
                .header("Accept", "application/json").POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
        JsonNode body = JSON.readTree(identity.body());
        if (!"000000".equals(body.path("code").asText())) throw new Rejected(401);
        if (!Arrays.asList("11", "12").contains(project)) throw new Rejected(400);
        HttpResponse<String> scope = CLIENT.send(HttpRequest.newBuilder(URI.create(upstream + "/project?" + project))
                .timeout(Duration.ofSeconds(3)).header("Cookie", "dlite_login_token=" + credential).GET().build(), HttpResponse.BodyHandlers.ofString());
        if (scope.statusCode() != 200) throw new Rejected(403);
        return body.path("data").path("id").asInt();
    }

    public static class BridgeFilter implements Filter {
        public void doFilter(ServletRequest req, ServletResponse res, FilterChain chain) throws IOException, ServletException {
            HttpServletRequest request = (HttpServletRequest) req;
            HttpServletResponse response = (HttpServletResponse) res;
            if (RequestContextHolder.getRequestAttributes() != null || PROJECT.get() != null || TenantContextHolder.get() != null) LEAKS.incrementAndGet();
            ServletRequestAttributes attributes = new ServletRequestAttributes(request, response);
            RequestContextHolder.setRequestAttributes(attributes);
            try {
                String project = request.getHeader("X-Portal-Project-Id");
                String credential = cookie(request.getHeader("Cookie"));
                int user = validate(credential, project);
                PROJECT.set(project);
                TenantContextHolder.set(Integer.valueOf(project));
                String internal = INTERNAL.computeIfAbsent(credential + ":" + project,
                        key -> StpUtil.createLoginSession(user, new SaLoginModel().setTimeout(60)));
                logic.setTokenValueToStorage(internal);
                chain.doFilter(request, response);
            } catch (Rejected rejected) { response.setStatus(rejected.status); }
            catch (Exception failure) { throw new ServletException(failure); }
            finally {
                PROJECT.remove(); TenantContextHolder.clear();
                attributes.requestCompleted(); RequestContextHolder.resetRequestAttributes();
            }
        }
    }

    @Configuration @EnableWebMvc
    public static class Mvc implements WebMvcConfigurer {
        public void addInterceptors(InterceptorRegistry registry) {
            // Use the actual Dinky AppConfig SaInterceptor and its route callback, not a replacement.
            class Capture extends InterceptorRegistry {
                HandlerInterceptor sa;
                public InterceptorRegistration addInterceptor(HandlerInterceptor interceptor) {
                    if (interceptor instanceof SaInterceptor) sa = interceptor;
                    return super.addInterceptor(interceptor);
                }
            }
            Capture capture = new Capture(); new AppConfig().addInterceptors(capture);
            registry.addInterceptor(Objects.requireNonNull(capture.sa)).addPathPatterns("/api/**");
        }
    }

    @RestController
    public static class ProbeController {
        @GetMapping("/api/probe") @SaCheckLogin @SaCheckPermission("task:read")
        public String identity() { return StpUtil.isLogin() + ":" + StpUtil.getLoginIdAsInt() + ":" + TenantContextHolder.get(); }
        @GetMapping("/api/edit") @SaCheckLogin @SaCheckPermission("task:edit")
        public String edit() { return "edited"; }
        @GetMapping("/api/failure") @SaCheckLogin
        public String failure() { throw new IllegalStateException("fixture failure"); }
        @GetMapping("/api/raw-token-info") @SaCheckLogin
        public String unsafeTokenInfo() { return StpUtil.getTokenInfo().getTokenValue(); }
    }

    @RestControllerAdvice
    public static class ProbeErrors {
        @ExceptionHandler(NotPermissionException.class) @ResponseStatus(org.springframework.http.HttpStatus.FORBIDDEN)
        public String forbidden() { return "forbidden"; }
        @ExceptionHandler(NotLoginException.class) @ResponseStatus(org.springframework.http.HttpStatus.UNAUTHORIZED)
        public String unauthorized() { return "unauthorized"; }
        @ExceptionHandler(IllegalStateException.class) @ResponseStatus(org.springframework.http.HttpStatus.INTERNAL_SERVER_ERROR)
        public String failure() { return "fixture failure"; }
    }

    static void handle(HttpServerExchange exchange, HttpHandler servlet) {
        try {
            if (exchange.getRequestPath().equals("/ws/portal")) {
                if (!"http://p0.test".equals(exchange.getRequestHeaders().getFirst("Origin"))) { exchange.setStatusCode(403); exchange.endExchange(); return; }
                String project = exchange.getQueryParameters().containsKey("projectId") ? exchange.getQueryParameters().get("projectId").getFirst() : "";
                int user = validate(cookie(exchange.getRequestHeaders().getFirst(Headers.COOKIE)), project);
                // A per-exchange Principal reaches JSR-356 Session, without shared Configurator properties.
                SecurityContextImpl security = new SecurityContextImpl(exchange, null);
                security.authenticationComplete(new ProbeAccount(user + ":" + project), "PORTAL-P0", false);
                exchange.setSecurityContext(security);
            }
            servlet.handleRequest(exchange);
        } catch (Rejected rejected) { exchange.setStatusCode(rejected.status); exchange.endExchange(); }
        catch (Exception failure) { exchange.setStatusCode(500); exchange.endExchange(); }
    }

    static class ProbeAccount implements Account {
        final String name;
        ProbeAccount(String name) { this.name = name; }
        public Principal getPrincipal() { return () -> name; }
        public Set<String> getRoles() { return Collections.singleton("member"); }
    }

    @ServerEndpoint("/ws/portal")
    public static class ProbeSocket {
        @OnOpen public void open(Session session) throws IOException {
            Principal principal = session.getUserPrincipal();
            if (principal == null) { session.close(new CloseReason(CloseReason.CloseCodes.VIOLATED_POLICY, "identity required")); return; }
            session.getBasicRemote().sendText(principal.getName());
        }
        @OnMessage public String echo(String message, Session session) { return session.getUserPrincipal().getName(); }
    }

    static class Rejected extends Exception { final int status; Rejected(int status) { this.status = status; } }

    static HttpResponse<String> request(String path, String credential, String project) throws Exception {
        return CLIENT.send(HttpRequest.newBuilder(URI.create(base + path)).timeout(Duration.ofSeconds(5))
                .header("Cookie", "dlite_login_token=" + credential + "; dinky-token=client-forged")
                .header("dinky-token", "client-forged").header("X-Portal-Project-Id", project).GET().build(), HttpResponse.BodyHandlers.ofString());
    }

    static void check(String label, boolean condition) {
        if (!condition) throw new AssertionError(label);
        passed++; RESULTS.add("PASS: " + label);
    }

    static CompletableFuture<String> socket(String credential, String project, String origin) {
        CompletableFuture<String> result = new CompletableFuture<>();
        CLIENT.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(4))
                .header("Cookie", "dlite_login_token=" + credential).header("Origin", origin)
                .buildAsync(URI.create(base.replace("http:", "ws:") + "/ws/portal?projectId=" + project), new WebSocket.Listener() {
                    public void onOpen(WebSocket socket) { socket.request(1); }
                    public CompletionStage<?> onText(WebSocket socket, CharSequence text, boolean last) {
                        result.complete(text.toString()); socket.sendClose(WebSocket.NORMAL_CLOSURE, "done"); return null;
                    }
                    public void onError(WebSocket socket, Throwable error) { result.completeExceptionally(error); }
                    public CompletionStage<?> onClose(WebSocket socket, int status, String reason) {
                        result.completeExceptionally(new IllegalStateException("Closed before identity: " + status + " " + reason));
                        return null;
                    }
                }).whenComplete((socket, error) -> { if (error != null) result.completeExceptionally(error); });
        return result.orTimeout(6, TimeUnit.SECONDS);
    }

    static boolean rejectedSocket(String credential, String project, String origin, int status) throws Exception {
        try { socket(credential, project, origin).get(7, TimeUnit.SECONDS); return false; }
        catch (ExecutionException failure) {
            Throwable cause = failure.getCause();
            while (cause != null) {
                if (cause instanceof WebSocketHandshakeException) return ((WebSocketHandshakeException) cause).getResponse().statusCode() == status;
                cause = cause.getCause();
            }
            throw failure;
        }
    }

    static void runChecks() throws Exception {
        HttpResponse<String> first = request("/api/probe", "fixture-alice-a", "11");
        check("Real Undertow + Spring MVC + Dinky AppConfig SaInterceptor: login and permission annotations", first.statusCode() == 200 && first.body().equals("true:101:11"));
        String internal = INTERNAL.get("fixture-alice-a:11");
        check("Internal credential absent from HTTP body, response headers and Set-Cookie", !first.body().contains(internal) && !first.headers().map().toString().contains(internal) && !first.headers().firstValue("Set-Cookie").isPresent());
        check("Client-supplied dinky-token cannot replace Portal identity", request("/api/probe?dinky-token=client-forged", "fixture-bob-b", "12").body().equals("true:202:12"));
        check("No valid Portal cookie is rejected before business handler", request("/api/probe", "invalid", "11").statusCode() == 401);
        check("Project selection is validated by HTTP upstream fixture", request("/api/probe", "fixture-bob-b", "11").statusCode() == 403);
        check("Project 11 edit permission succeeds", request("/api/edit", "fixture-alice-a", "11").statusCode() == 200);
        check("Same user in project 12 cannot reuse project 11 permissions", request("/api/edit", "fixture-alice-b", "12").statusCode() == 403);
        check("Same user two sessions remain valid with PORTAL concurrent=true/share=false", request("/api/probe", "fixture-alice-a", "11").body().equals("true:101:11") && !INTERNAL.get("fixture-alice-a:11").equals(INTERNAL.get("fixture-alice-b:12")));
        List<CompletableFuture<Boolean>> calls = new ArrayList<>();
        for (int i = 0; i < 32; i++) {
            final boolean a = i % 2 == 0;
            calls.add(CompletableFuture.supplyAsync(() -> {
                try { return request("/api/probe", a ? "fixture-alice-a" : "fixture-bob-b", a ? "11" : "12").body().equals(a ? "true:101:11" : "true:202:12"); }
                catch (Exception error) { throw new CompletionException(error); }
            }));
        }
        for (CompletableFuture<Boolean> call : calls) if (!call.get(10, TimeUnit.SECONDS)) throw new AssertionError("concurrent identity mix-up");
        check("32 concurrent requests preserve per-request user/project identity", true);
        check("Controller exception is exercised", request("/api/failure", "fixture-alice-a", "11").statusCode() == 500);
        check("Thread reuse after exceptions has no prior request/user/tenant context", request("/api/probe", "fixture-bob-b", "12").body().equals("true:202:12") && LEAKS.get() == 0);
        check("Unmodified raw tokenInfo DOES expose internal credential (required endpoint restriction)", request("/api/raw-token-info", "fixture-alice-a", "11").body().equals(internal));
        check("JSR-356 handshake accepts Cookie identity without URL credential", socket("fixture-alice-a", "11", "http://p0.test").get().equals("101:11"));
        check("JSR-356 handshake rejects missing/invalid Portal cookie", rejectedSocket("invalid", "11", "http://p0.test", 401));
        check("JSR-356 handshake rejects unauthorized project", rejectedSocket("fixture-bob-b", "11", "http://p0.test", 403));
        check("JSR-356 handshake rejects disallowed Origin", rejectedSocket("fixture-alice-a", "11", "http://evil.test", 403));
        List<CompletableFuture<String>> sockets = new ArrayList<>();
        for (int i = 0; i < 12; i++) sockets.add(socket(i % 2 == 0 ? "fixture-alice-a" : "fixture-bob-b", i % 2 == 0 ? "11" : "12", "http://p0.test"));
        for (int i = 0; i < sockets.size(); i++) if (!sockets.get(i).get().equals(i % 2 == 0 ? "101:11" : "202:12")) throw new AssertionError("socket principal mix-up");
        check("12 simultaneous WebSocket handshakes retain separate Principals", true);
        USERS.remove("fixture-alice-a");
        check("Revoked Portal fixture is rejected despite existing internal Sa-Token state", request("/api/probe", "fixture-alice-a", "11").statusCode() == 401);
        HttpResponse<String> stolen = CLIENT.send(HttpRequest.newBuilder(URI.create(base + "/api/probe"))
                .header("dinky-token", internal).header("X-Portal-Project-Id", "11").GET().build(), HttpResponse.BodyHandlers.ofString());
        check("Even an actual internal token without a Portal cookie cannot authenticate", stolen.statusCode() == 401);
        check("Revoked fixture cannot open a new WebSocket", rejectedSocket("fixture-alice-a", "11", "http://p0.test", 401));
        int before = DB_DELETES.get();
        StpUtil.logoutByTokenValue(internal);
        check("Existing Dinky SaTokenDao deletion invokes business TokenMapper (must split persistence)", DB_DELETES.get() > before);
        check("Prototype uses Dinky's actual custom TokenService DAO", SaManager.getSaTokenDao() == dao);
        check("Installing Dinky DAO automatically reads persisted tokens via init (must disable in PORTAL)", DB_READS.get() == 1);
        SaManager.getConfig().setIsConcurrent(false).setIsShare(true);
        String legacyA = StpUtil.createLoginSession(909);
        String legacyB = StpUtil.createLoginSession(909);
        check("Dinky LOCAL concurrent=false invalidates earlier internal session (PORTAL needs different policy)",
                !legacyA.equals(legacyB) && StpUtil.getLoginIdByToken(legacyA) == null && StpUtil.getLoginIdByToken(legacyB) != null);
        SaManager.getConfig().setIsConcurrent(true).setIsShare(false);
        check("No request attributes remain on harness thread", RequestContextHolder.getRequestAttributes() == null && PROJECT.get() == null && TenantContextHolder.get() == null);
    }
}
