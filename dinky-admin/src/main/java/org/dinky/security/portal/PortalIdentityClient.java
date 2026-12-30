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

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;

import javax.servlet.http.Cookie;
import javax.servlet.http.HttpServletRequest;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import lombok.RequiredArgsConstructor;

@Component
@RequiredArgsConstructor
public class PortalIdentityClient {
    private final PortalProperties properties;
    private final ObjectMapper json;
    private final Map<String, Cached> cache = new LinkedHashMap<>();

    private static class Cached {
        final PortalIdentity identity;
        final long expires;

        Cached(PortalIdentity identity, long expires) {
            this.identity = identity;
            this.expires = expires;
        }
    }

    public String credential(HttpServletRequest request) {
        return credential(request.getCookies());
    }

    public String handshakeCredential(String header) {
        java.util.List<Cookie> cookies = new java.util.ArrayList<>();
        if (header != null)
            for (String segment : header.split(";")) {
                String[] pair = segment.trim().split("=", 2);
                if (pair.length == 2
                        && (pair[0].equals(properties.getPortal().getCookieName())
                                || pair[0].equals(properties.getPortal().getAlternateCookieName())))
                    cookies.add(new Cookie(pair[0], pair[1]));
            }
        return credential(cookies.toArray(new Cookie[0]));
    }

    private String credential(Cookie[] cookies) {
        String primary = null, alternate = null;
        if (cookies != null)
            for (Cookie cookie : cookies) {
                if (cookie.getName().equals(properties.getPortal().getCookieName())) {
                    if (primary != null) throw new PortalFailure(HttpStatus.UNAUTHORIZED, "Ambiguous Portal cookie");
                    primary = cookie.getValue();
                } else if (!properties.getPortal().getAlternateCookieName().isEmpty()
                        && cookie.getName().equals(properties.getPortal().getAlternateCookieName())) {
                    if (alternate != null) throw new PortalFailure(HttpStatus.UNAUTHORIZED, "Ambiguous Portal cookie");
                    alternate = cookie.getValue();
                }
            }
        String value = primary != null ? primary : alternate;
        if (value == null
                || value.isEmpty()
                || value.length() > 4096
                || !value.matches("[\\x21-\\x7E]+")
                || value.contains(";")
                || value.contains(",")
                || value.contains("\\")
                || value.contains("\"")) throw new PortalFailure(HttpStatus.UNAUTHORIZED, "Portal login required");
        return value;
    }

    public static String fingerprint(String credential) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(credential.getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder();
            for (byte item : hash) result.append(String.format("%02x", item & 0xff));
            return result.toString();
        } catch (Exception e) {
            throw new IllegalStateException("Digest unavailable", e);
        }
    }

    public void invalidate(String credential) {
        synchronized (cache) {
            cache.remove(fingerprint(credential));
        }
    }

    public PortalIdentity resolve(String credential) {
        String key = fingerprint(credential);
        long now = System.currentTimeMillis();
        synchronized (cache) {
            Cached hit = cache.get(key);
            if (hit != null && hit.expires > now) return hit.identity;
            cache.remove(key);
        }
        PortalIdentity identity = fetch(credential);
        int ttl = properties.getPortal().getCacheTtlSeconds();
        if (ttl > 0)
            synchronized (cache) {
                cache.entrySet().removeIf(e -> e.getValue().expires <= now);
                while (cache.size() >= properties.getPortal().getCacheMaxEntries())
                    cache.remove(cache.keySet().iterator().next());
                cache.put(key, new Cached(identity, now + ttl * 1000L));
            }
        return identity;
    }

    private PortalIdentity fetch(String credential) {
        JsonNode data = post(properties.getPortal().getValidateUrl(), credential, "");
        String id = data.path("id").asText("");
        String account = data.path("name").asText("");
        int type = data.path("type").asInt(-1);
        if (data.hasNonNull("status") && data.path("status").asInt(-1) != 0)
            throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal account disabled");
        if (!id.matches("[1-9][0-9]*")
                || account.isEmpty()
                || account.length() > 50
                || !account.equals(account.trim())
                || account.chars().anyMatch(Character::isISOControl)
                || type < 0
                || type > 3) throw new PortalFailure(HttpStatus.BAD_GATEWAY, "Invalid Portal identity");
        JsonNode tree = post(
                properties.getPortal().getPermissionsUrl(),
                credential,
                "systemCode=" + properties.getPortal().getPermissionSystemCode());
        if (!tree.isArray()) throw new PortalFailure(HttpStatus.BAD_GATEWAY, "Invalid Portal permission tree");
        java.util.Set<String> granted = new java.util.HashSet<>();
        // Portal's menu service treats server-verified types 0 and 1 as administrators.
        // viewMyFunctionTree reports explicit grants, so its unchecked state does not
        // revoke their implicit access to the returned, visible function definitions.
        collectGrants(tree, granted, 0, type == 0 || type == 1, false);
        return new PortalIdentity(id, account, type, granted);
    }

    // checked alone is insufficient: pending approvals also have checked=true in Portal.
    static void collectGrants(JsonNode nodes, java.util.Set<String> granted, int depth) {
        collectGrants(nodes, granted, depth, false, false);
    }

    private static void collectGrants(
            JsonNode nodes,
            java.util.Set<String> granted,
            int depth,
            boolean portalAdministrator,
            boolean realtimeBranch) {
        if (depth > 32) throw new PortalFailure(HttpStatus.BAD_GATEWAY, "Portal permission tree too deep");
        for (JsonNode node : nodes) {
            String code = node.path("id").asText("");
            boolean inRealtime = realtimeBranch || code.equals("dinky-realtime");
            boolean explicitGrant = node.path("checked").asBoolean(false)
                    && node.path("authStatus").asInt(-1) == 0;
            if ((explicitGrant || (portalAdministrator && inRealtime))
                    && (code.equals("dinky-realtime")
                            || code.equals("dinky-platform-admin")
                            || code.matches("dinky-menu-[0-9]+"))) granted.add(code);
            JsonNode children = node.path("children");
            if (children.isArray()) collectGrants(children, granted, depth + 1, portalAdministrator, inRealtime);
        }
    }

    private JsonNode post(String url, String credential, String form) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(properties.getPortal().getConnectTimeoutMs());
            connection.setReadTimeout(properties.getPortal().getReadTimeoutMs());
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Cookie", properties.getPortal().getCookieName() + "=" + credential);
            connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            connection.setDoOutput(true);
            try (java.io.OutputStream output = connection.getOutputStream()) {
                output.write(form.getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            if (status == 401) throw new PortalFailure(HttpStatus.UNAUTHORIZED, "Portal session expired");
            if (status == 403) throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal access denied");
            if (status < 200 || status >= 300)
                throw new PortalFailure(HttpStatus.BAD_GATEWAY, "Invalid Portal response");
            JsonNode root;
            try (InputStream stream = connection.getInputStream()) {
                byte[] body = new byte[2097153];
                int count = 0, n;
                while (count < body.length && (n = stream.read(body, count, body.length - count)) != -1) count += n;
                if (count == body.length) throw new PortalFailure(HttpStatus.BAD_GATEWAY, "Portal response too large");
                root = json.readTree(new String(body, 0, count, StandardCharsets.UTF_8));
            }
            if (root == null) throw new PortalFailure(HttpStatus.BAD_GATEWAY, "Empty Portal response");
            String code = root.path("code").asText();
            if ("401".equals(code)) throw new PortalFailure(HttpStatus.UNAUTHORIZED, "Portal session expired");
            if ("403".equals(code)) throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal access denied");
            if (!"000000".equals(code) && !"0".equals(code))
                throw new PortalFailure(HttpStatus.BAD_GATEWAY, "Portal rejected identity lookup");
            return root.path("data");
        } catch (PortalFailure failure) {
            throw failure;
        } catch (java.io.IOException failure) {
            if (failure instanceof com.fasterxml.jackson.core.JsonProcessingException)
                throw new PortalFailure(HttpStatus.BAD_GATEWAY, "Invalid Portal JSON");
            throw new PortalFailure(HttpStatus.SERVICE_UNAVAILABLE, "Portal service unavailable");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
