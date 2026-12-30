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

import java.net.URI;

import javax.annotation.PostConstruct;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import lombok.Data;

@Data
@Component
@ConfigurationProperties(prefix = "security.authentication")
public class PortalProperties {
    private String type = "LOCAL";
    private Portal portal = new Portal();

    public boolean isPortal() {
        return "PORTAL".equals(type);
    }

    @Data
    public static class Portal {
        private String validateUrl = "";
        private String permissionsUrl = "";
        private String permissionSystemCode = "dlite";
        private String loginEntry = "/portal";
        private String logoutUrl = "/dlite-portal/portal/portal-logout";
        private String cookieName = "dlite_login_token";
        private String alternateCookieName = "lvfa_token";
        private int connectTimeoutMs = 3000;
        private int readTimeoutMs = 5000;
        private int cacheTtlSeconds = 30;
        private int cacheMaxEntries = 10000;
        private int connectionRecheckSeconds = 15;
        private String publicOrigin = "";
    }

    @PostConstruct
    public void validate() {
        if (!"LOCAL".equals(type) && !isPortal()) throw new IllegalArgumentException("Unsupported authentication mode");
        if (!isPortal()) return;
        if (portal.permissionSystemCode == null || !portal.permissionSystemCode.matches("[A-Za-z0-9_-]{1,64}"))
            throw new IllegalArgumentException("Configure the Portal authorization product system code");
        URI uri = URI.create(portal.validateUrl);
        if (!("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
                || uri.getHost() == null
                || uri.getUserInfo() != null
                || uri.getFragment() != null
                || uri.getQuery() != null)
            throw new IllegalArgumentException("Configure a fixed Portal validation URL");
        URI permissions = URI.create(portal.permissionsUrl);
        if (!("http".equals(permissions.getScheme()) || "https".equals(permissions.getScheme()))
                || permissions.getHost() == null
                || permissions.getUserInfo() != null
                || permissions.getQuery() != null
                || permissions.getFragment() != null
                || !uri.getScheme().equals(permissions.getScheme())
                || !uri.getAuthority().equals(permissions.getAuthority()))
            throw new IllegalArgumentException("Configure a fixed same-origin Portal permissions URL");
        if (!localPath(portal.loginEntry) || !localPath(portal.logoutUrl))
            throw new IllegalArgumentException("Portal navigation must use same-origin absolute paths");
        if (portal.connectTimeoutMs < 1
                || portal.readTimeoutMs < 1
                || portal.cacheTtlSeconds < 0
                || portal.cacheTtlSeconds > 30
                || portal.cacheMaxEntries < 1
                || portal.connectionRecheckSeconds < 1
                || portal.connectionRecheckSeconds > 15)
            throw new IllegalArgumentException("Invalid Portal timeout/cache configuration");
        if (!portal.cookieName.matches("[A-Za-z0-9_-]+") || !portal.alternateCookieName.matches("[A-Za-z0-9_-]*"))
            throw new IllegalArgumentException("Invalid Portal cookie name");
        if (!portal.publicOrigin.isEmpty()) {
            URI origin = URI.create(portal.publicOrigin);
            if (!("http".equals(origin.getScheme()) || "https".equals(origin.getScheme()))
                    || origin.getHost() == null
                    || origin.getUserInfo() != null
                    || origin.getQuery() != null
                    || origin.getFragment() != null
                    || (origin.getPath() != null && !origin.getPath().isEmpty()))
                throw new IllegalArgumentException("public-origin must be an exact HTTP origin without path");
        }
    }

    private static boolean localPath(String value) {
        return value != null
                && value.startsWith("/")
                && !value.startsWith("//")
                && !value.contains("\\")
                && !value.contains("\r")
                && !value.contains("\n");
    }
}
