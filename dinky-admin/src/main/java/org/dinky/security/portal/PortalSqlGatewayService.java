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
import org.dinky.crypto.CryptoComponent;
import org.dinky.data.dto.UserDTO;
import org.dinky.data.model.ClusterInstance;
import org.dinky.data.model.FragmentVariable;
import org.dinky.executor.VariableManager;
import org.dinky.gateway.SqlCliMode;
import org.dinky.gateway.SqlClientOptions;
import org.dinky.gateway.sqlgateway.cli.SqlClientAdapter;
import org.dinky.mapper.PortalTerminalMapper;
import org.dinky.utils.FragmentVariableUtils;
import org.dinky.ws.SqlGatewayHandshake;

import java.io.IOException;
import java.io.OutputStream;
import java.io.PipedInputStream;
import java.io.PipedOutputStream;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.annotation.PreDestroy;
import javax.websocket.CloseReason;
import javax.websocket.Session;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import lombok.RequiredArgsConstructor;

/** Dedicated CLI sessions; no client-selected address, history path or reusable session handle. */
@Component
@ConditionalOnProperty(name = "security.authentication.type", havingValue = "PORTAL")
@RequiredArgsConstructor
public class PortalSqlGatewayService {
    private final PortalIdentityClient identities;
    private final PortalUserProvisioningService users;
    private final PortalProperties properties;
    private final PortalTerminalMapper resources;
    private final CryptoComponent crypto;
    private final ObjectMapper json;
    private final Map<Session, Connection> connections = new ConcurrentHashMap<>();
    private final ExecutorService workers =
            new ThreadPoolExecutor(0, 64, 30, TimeUnit.SECONDS, new SynchronousQueue<>(), runnable -> {
                Thread thread = new Thread(runnable, "portal-sql-terminal");
                thread.setDaemon(true);
                return thread;
            });

    static final class Connection {
        final PortalConnectionService.Actor actor;
        final int userId;
        final int clusterId;
        final String address;
        final String sessionId = "portal_" + UUID.randomUUID().toString().replace("-", "");
        final AtomicBoolean closed = new AtomicBoolean();
        volatile long checked;
        volatile long lastHeartbeat = System.currentTimeMillis();
        volatile long lastInput = System.currentTimeMillis();
        Client client;
        PipedInputStream output;
        Path directory;
        Future<?> runner;
        Future<?> reader;
        SqlClientOptions options;

        Connection(PortalConnectionService.Actor actor, int userId, ClusterInstance cluster) {
            this.actor = actor;
            this.userId = userId;
            this.clusterId = cluster.getId();
            this.address = cluster.getHosts();
        }
    }

    interface Client extends AutoCloseable {
        void start();

        void event(SqlClientAdapter.WsEvent event, SqlClientAdapter.WsEvent.EventType type) throws IOException;

        void close() throws IOException;
    }

    protected Client createClient(SqlClientOptions options, OutputStream output) throws IOException {
        SqlClientAdapter adapter = new SqlClientAdapter(new PipedInputStream(), output, options);
        return new Client() {
            public void start() {
                adapter.startClient();
            }

            public void event(SqlClientAdapter.WsEvent event, SqlClientAdapter.WsEvent.EventType type)
                    throws IOException {
                adapter.onMessage(event, type);
            }

            public void close() throws IOException {
                adapter.close();
            }
        };
    }

    static void requirePermission(UserDTO user) {
        boolean page =
                user.getMenuList().stream().anyMatch(m -> "C".equals(m.getType()) && "/datastudio".equals(m.getPath()));
        boolean terminal = Boolean.TRUE.equals(user.getUser().getSuperAdminFlag())
                || user.getMenuList().stream().anyMatch(m -> "datastudio:terminal".equals(m.getPerms()));
        if (!page || !terminal)
            throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal SQL terminal permission required");
    }

    private UserDTO authorize(PortalConnectionService.Actor actor) {
        try {
            PortalIdentity identity = identities.resolve(actor.credential);
            if (!actor.account.equals(identity.getAccount()))
                throw new PortalFailure(HttpStatus.UNAUTHORIZED, "Identity changed");
            UserDTO user = users.view(users.resolve(identity), actor.tenant, identity);
            requirePermission(user);
            return user;
        } finally {
            TenantContextHolder.clear();
        }
    }

    public List<ClusterInstance> clusters(PortalRequestContext context) {
        requirePermission(context.getUser());
        return resources.clusters(context.getUser().getCurrentTenant().getId());
    }

    static String parameter(Session session, String name, String fallback) {
        List<String> values = session.getRequestParameterMap().get(name);
        if (values == null) return fallback;
        if (values.size() != 1) throw new IllegalArgumentException("Duplicate parameter");
        return values.get(0);
    }

    static int size(String value, int min, int max) {
        int result = Integer.parseInt(value);
        if (result < min || result > max) throw new IllegalArgumentException("Invalid terminal size");
        return result;
    }

    private ClusterInstance cluster(int id, int tenant) {
        ClusterInstance cluster = resources.cluster(id, tenant);
        if (cluster == null
                || !Objects.equals(cluster.getTenantId(), tenant)
                || !Boolean.TRUE.equals(cluster.getEnabled())
                || !Arrays.asList("standalone", "yarn-session", "kubernetes-session")
                        .contains(cluster.getType()))
            throw new PortalFailure(HttpStatus.FORBIDDEN, "Cluster unavailable in selected tenant");
        return cluster;
    }

    String initSql(String sql, int tenant) {
        if (sql.length() > 16384) throw new IllegalArgumentException("Init SQL too large");
        Set<String> names = SqlGatewayHandshake.findPlaceholderNames(sql);
        Map<String, String> values = new LinkedHashMap<>();
        if (!names.isEmpty())
            for (FragmentVariable variable : resources.variables(tenant)) {
                if (!Objects.equals(variable.getTenantId(), tenant) || !names.contains(variable.getName())) continue;
                String value = variable.getFragmentValue();
                values.put(
                        variable.getName(),
                        FragmentVariableUtils.isSensitive(variable.getName()) && value != null
                                ? crypto.decryptText(value)
                                : value);
            }
        VariableManager manager = new VariableManager();
        manager.registerVariable(values);
        return manager.replaceRegisteredVariable(sql);
    }

    public void open(Session session) {
        Connection connection = null;
        try {
            if (!properties.isPortal() || !(session.getUserPrincipal() instanceof PortalConnectionService.Actor))
                throw new PortalFailure(HttpStatus.UNAUTHORIZED, "PORTAL identity required");
            for (String forbidden : Arrays.asList(
                    "token", "dinky-token", "sessionId", "connectAddress", "historyFilePath", "mode", "initSql"))
                if (session.getRequestParameterMap().containsKey(forbidden))
                    throw new IllegalArgumentException("Unsupported terminal parameter");
            PortalConnectionService.Actor actor = (PortalConnectionService.Actor) session.getUserPrincipal();
            UserDTO user = authorize(actor);
            int id = Integer.parseInt(parameter(session, "clusterId", ""));
            ClusterInstance cluster = cluster(id, actor.tenant);
            connection = new Connection(actor, user.getUser().getId(), cluster);
            synchronized (connections) {
                if (connections.size() >= 32
                        || connections.values().stream()
                                        .filter(c -> c.actor.account.equals(actor.account))
                                        .count()
                                >= 4) throw new PortalFailure(HttpStatus.TOO_MANY_REQUESTS, "Terminal limit reached");
                connections.put(session, connection);
            }
            connection.options = SqlClientOptions.builder()
                    .mode(SqlCliMode.MODE_EMBEDDED)
                    .sessionId(connection.sessionId)
                    .connectAddress(cluster.getHosts())
                    .terminalSize(new SqlClientOptions.TerminalSize(
                            size(parameter(session, "cols", "80"), 20, 500),
                            size(parameter(session, "rows", "24"), 5, 200)))
                    .build();
            session.setMaxTextMessageBufferSize(32768);
            connection.checked = System.currentTimeMillis();
        } catch (Exception failure) {
            close(
                    session,
                    failure instanceof PortalFailure && ((PortalFailure) failure).getStatus() == HttpStatus.UNAUTHORIZED
                            ? 4401
                            : 4403);
        }
    }

    private void start(Session session, Connection connection, String sql) throws IOException {
        final Connection active = connection;
        synchronized (connection) {
            if (connection.closed.get()) return;
            if (connection.client != null) throw new IllegalArgumentException("Terminal already initialized");
            connection.directory = Files.createDirectories(Paths.get(
                    "./tmp/flink-sql-history/portal",
                    String.valueOf(connection.actor.tenant),
                    String.valueOf(connection.userId),
                    connection.sessionId));
            connection.output = new PipedInputStream(65536);
            PipedOutputStream output = new PipedOutputStream(connection.output);
            try {
                connection.options.setInitSql(initSql(sql, connection.actor.tenant));
                connection.options.setHistoryFilePath(
                        connection.directory.resolve("history").toString());
                connection.client = createClient(connection.options, output);
            } catch (Exception failure) {
                output.close();
                throw failure;
            }
            connection.runner = workers.submit(() -> {
                int code = 1000;
                try {
                    if (!active.closed.get()) active.client.start();
                } catch (Exception ignored) {
                    /* Do not send credentials or server stack traces. */
                    code = 1011;
                } finally {
                    close(session, code);
                    try {
                        active.client.close();
                    } catch (Exception ignored) {
                    }
                    deleteHistory(active);
                }
            });
            connection.reader = workers.submit(() -> {
                try {
                    byte[] buffer = new byte[4096];
                    int count;
                    while (!active.closed.get() && (count = active.output.read(buffer)) != -1)
                        session.getBasicRemote().sendBinary(ByteBuffer.wrap(buffer, 0, count));
                } catch (Exception ignored) {
                } finally {
                    close(session, 1000);
                }
            });
        }
    }

    private void recheck(Connection connection) {
        UserDTO user = authorize(connection.actor);
        if (!Objects.equals(user.getUser().getId(), connection.userId)
                || !Objects.equals(
                        cluster(connection.clusterId, connection.actor.tenant).getHosts(), connection.address))
            throw new PortalFailure(HttpStatus.FORBIDDEN, "Terminal resource changed");
        connection.checked = System.currentTimeMillis();
    }

    public void message(Session session, String text) {
        Connection connection = connections.get(session);
        if (connection == null) {
            close(session, 4401);
            return;
        }
        try {
            if (text.length() > 32768) throw new IllegalArgumentException("Message too large");
            JsonNode node = json.readTree(text);
            String type = node.path("type").asText();
            if (node.has("sessionId")) throw new IllegalArgumentException("Session is fixed");
            if (System.currentTimeMillis() - connection.checked
                    >= properties.getPortal().getConnectionRecheckSeconds() * 1000L) recheck(connection);
            if ("TERM_INIT".equals(type) && node.path("data").isTextual()) {
                start(session, connection, node.path("data").asText());
                return;
            }
            if ("TERM_HEART_EVENT".equals(type)) {
                connection.lastHeartbeat = System.currentTimeMillis();
                return;
            }
            if ("TERM_CLOSE_EVENT".equals(type)) {
                close(session, 1000);
                return;
            }
            if (!Arrays.asList("TERM_KEY_EVENT", "TERM_RESIZE").contains(type)
                    || !node.path("data").isTextual()) throw new IllegalArgumentException("Invalid terminal event");
            if ("TERM_RESIZE".equals(type)) {
                JsonNode dimensions = json.readTree(node.path("data").asText());
                size(dimensions.path("columns").asText(), 20, 500);
                size(dimensions.path("rows").asText(), 5, 200);
            } else connection.lastInput = System.currentTimeMillis();
            SqlClientAdapter.WsEvent event = new SqlClientAdapter.WsEvent();
            event.setType(type);
            event.setData(node.path("data").asText());
            if (connection.client == null) throw new IllegalArgumentException("Terminal not initialized");
            if (!connection.closed.get())
                connection.client.event(event, SqlClientAdapter.WsEvent.EventType.getEventType(type));
        } catch (Exception failure) {
            close(session, 4403);
        }
    }

    @Scheduled(fixedDelay = 1000)
    public void tick() {
        connections.forEach((session, connection) -> {
            try {
                long now = System.currentTimeMillis();
                if (!session.isOpen()
                        || (connection.client == null && now - connection.lastInput > 10000)
                        || now - connection.lastHeartbeat > 90000
                        || now - connection.lastInput > 1800000) {
                    close(session, 1000);
                    return;
                }
                if (now - connection.checked >= properties.getPortal().getConnectionRecheckSeconds() * 1000L)
                    recheck(connection);
            } catch (Exception failure) {
                close(session, 4403);
            }
        });
    }

    public void revoke(String credential) {
        connections.forEach((session, connection) -> {
            if (connection.actor.credential.equals(credential)) close(session, 4401);
        });
    }

    public void close(Session session, int code) {
        Connection connection = connections.remove(session);
        if (connection != null && connection.closed.compareAndSet(false, true))
            synchronized (connection) {
                try {
                    if (connection.client != null) connection.client.close();
                } catch (Exception ignored) {
                }
                try {
                    if (connection.output != null) connection.output.close();
                } catch (Exception ignored) {
                }
                if (connection.runner != null) connection.runner.cancel(true);
                if (connection.reader != null) connection.reader.cancel(true);
                deleteHistory(connection);
            }
        try {
            if (session.isOpen())
                session.close(new CloseReason(CloseReason.CloseCodes.getCloseCode(code), "Portal terminal closed"));
        } catch (Exception ignored) {
        }
    }

    private void deleteHistory(Connection connection) {
        // Delete only the two server-generated paths, never a client-controlled tree.
        if (connection.directory != null)
            try {
                Files.deleteIfExists(connection.directory.resolve("history"));
                Files.deleteIfExists(connection.directory);
            } catch (IOException ignored) {
            }
    }

    @PreDestroy
    public void shutdown() {
        new ArrayList<>(connections.keySet()).forEach(session -> close(session, 1001));
        workers.shutdownNow();
    }
}
