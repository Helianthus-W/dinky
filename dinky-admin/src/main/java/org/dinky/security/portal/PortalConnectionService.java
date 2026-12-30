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

import org.dinky.context.ConsoleContextHolder;
import org.dinky.context.TenantContextHolder;
import org.dinky.daemon.pool.FlinkJobThreadPool;
import org.dinky.data.dto.UserDTO;
import org.dinky.data.model.ProcessEntity;
import org.dinky.mapper.TaskMapper;

import java.security.Principal;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import javax.websocket.CloseReason;
import javax.websocket.Session;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import lombok.RequiredArgsConstructor;

@Component
@ConditionalOnProperty(name = "security.authentication.type", havingValue = "PORTAL")
@RequiredArgsConstructor
public class PortalConnectionService {
    private final PortalIdentityClient identities;
    private final PortalUserProvisioningService users;
    private final PortalProperties properties;
    private final TaskMapper tasks;
    private final ObjectMapper json;
    private final Map<Session, Connection> connections = new ConcurrentHashMap<>();

    public static final class Actor implements Principal {
        final String credential;
        final int tenant;
        final String account;

        Actor(String credential, int tenant, String account) {
            this.credential = credential;
            this.tenant = tenant;
            this.account = account;
        }

        public String getName() {
            return account;
        }

        @Override
        public String toString() {
            return "PortalActor";
        }
    }

    private static final class Connection {
        final Actor actor;
        final Map<String, Set<String>> topics = new ConcurrentHashMap<>();
        long nextCheck;
        UserDTO user;

        Connection(Actor actor) {
            this.actor = actor;
        }
    }

    public Actor authenticate(String credential, int tenant) {
        try {
            PortalIdentity identity = identities.resolve(credential);
            UserDTO view = users.view(users.resolve(identity), tenant, identity);
            if (view.getMenuList().stream().noneMatch(menu -> "C".equals(menu.getType())))
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Dinky access not provisioned");
            return new Actor(credential, tenant, identity.getAccount());
        } finally {
            TenantContextHolder.clear();
        }
    }

    public synchronized void open(Session session) {
        if (!(session.getUserPrincipal() instanceof Actor)) {
            close(session, 4401);
            return;
        }
        if (connections.size() >= 1024) {
            close(session, 1013);
            return;
        }
        Connection connection = new Connection((Actor) session.getUserPrincipal());
        if (refresh(session, connection)) connections.put(session, connection);
    }

    public void remove(Session session) {
        connections.remove(session);
    }

    public void revoke(String credential) {
        connections.forEach((session, connection) -> {
            if (connection.actor.credential.equals(credential)) close(session, 4401);
        });
    }

    public void message(Session session, String text) {
        Connection connection = connections.get(session);
        if (connection == null) {
            close(session, 4401);
            return;
        }
        try {
            if (text.length() > 16384) {
                close(session, 4403);
                return;
            }
            JsonNode root = json.readTree(text);
            if ("PING".equals(root.path("type").asText())) {
                session.getAsyncRemote().sendText("{\"type\":\"PONG\"}");
                return;
            }
            if (!"SUBSCRIBE".equals(root.path("type").asText())) return;
            connection.topics.clear();
            JsonNode topics = root.path("topics");
            if (!topics.isObject() || topics.size() > 5) {
                close(session, 4403);
                return;
            }
            topics.fields().forEachRemaining(entry -> {
                // Unscoped table/metric streams are deliberately not exposed by this endpoint.
                if (!Arrays.asList("TASK_RUN_INSTANCE", "PROCESS_CONSOLE", "JVM_INFO")
                        .contains(entry.getKey())) return;
                Set<String> values = new HashSet<>();
                if (entry.getValue().isArray())
                    for (JsonNode value : entry.getValue()) {
                        String name = value.asText();
                        if (name.matches("[A-Za-z0-9_.:-]{1,160}") && values.size() < 64) values.add(name);
                    }
                connection.topics.put(entry.getKey(), values);
            });
            tick(session, connection);
        } catch (Exception failure) {
            close(session, 4403);
        }
    }

    private boolean refresh(Session session, Connection connection) {
        try {
            PortalIdentity identity = identities.resolve(connection.actor.credential);
            if (!connection.actor.account.equals(identity.getAccount())) {
                close(session, 4401);
                return false;
            }
            connection.user = users.view(users.resolve(identity), connection.actor.tenant, identity);
            if (connection.user.getMenuList().stream().noneMatch(menu -> "C".equals(menu.getType())))
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Dinky access revoked");
            connection.nextCheck =
                    System.currentTimeMillis() + properties.getPortal().getConnectionRecheckSeconds() * 1000L;
            return true;
        } catch (PortalFailure failure) {
            close(
                    session,
                    failure.getStatus() == HttpStatus.UNAUTHORIZED
                            ? 4401
                            : failure.getStatus() == HttpStatus.FORBIDDEN ? 4403 : 1013);
            return false;
        } catch (RuntimeException failure) {
            close(session, 1013);
            return false;
        } finally {
            TenantContextHolder.clear();
        }
    }

    @Scheduled(fixedDelay = 1000)
    public void tick() {
        connections.forEach(this::tick);
    }

    private void tick(Session session, Connection connection) {
        synchronized (connection) {
            if (!session.isOpen()) {
                remove(session);
                return;
            }
            if (connection.nextCheck <= System.currentTimeMillis() && !refresh(session, connection)) return;
            try {
                TenantContextHolder.set(connection.actor.tenant);
                if (connection.topics.containsKey("TASK_RUN_INSTANCE")) {
                    Set<Integer> running =
                            new HashSet<>(FlinkJobThreadPool.getInstance().getCurrentMonitorTaskIds());
                    running.retainAll(tasks.portalTenantTaskIds(connection.actor.tenant));
                    send(session, "TASK_RUN_INSTANCE", Collections.singletonMap("RunningTaskId", running));
                }
                if (connection.topics.containsKey("PROCESS_CONSOLE")) {
                    Map<String, Object> data = new HashMap<>();
                    for (String key : connection.topics.get("PROCESS_CONSOLE")) {
                        ProcessEntity process =
                                ConsoleContextHolder.getInstances().getProcess(key);
                        if (process != null
                                && Objects.equals(process.getPortalTenantId(), connection.actor.tenant)
                                && Objects.equals(
                                        process.getPortalUserId(),
                                        connection.user.getUser().getId())) data.put(key, process);
                    }
                    send(session, "PROCESS_CONSOLE", data);
                }
                if (connection.topics.containsKey("JVM_INFO")
                        && Boolean.TRUE.equals(connection.user.getUser().getSuperAdminFlag()))
                    send(session, "JVM_INFO", org.dinky.data.metrics.Jvm.of());
            } catch (Exception failure) {
                close(session, 1013);
            } finally {
                TenantContextHolder.clear();
            }
        }
    }

    private void send(Session session, String topic, Object data) throws Exception {
        Map<String, Object> message = new HashMap<>();
        message.put("topic", topic);
        message.put("data", data);
        message.put("sessionId", session.getId());
        session.getAsyncRemote().sendText(json.writeValueAsString(message));
    }

    private void close(Session session, int code) {
        connections.remove(session);
        try {
            session.close(new CloseReason(CloseReason.CloseCodes.getCloseCode(code), "Portal connection closed"));
        } catch (Exception ignored) {
        }
    }
}
