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

import org.dinky.data.dto.UserDTO;

import javax.servlet.http.HttpServletRequest;

import org.springframework.http.HttpStatus;

/** Page-level checks complement the native operation permission annotations. */
public final class PortalEndpointAuthorization {
    private PortalEndpointAuthorization() {}

    private static boolean page(UserDTO user, String... paths) {
        return user.getMenuList().stream()
                .anyMatch(menu -> "C".equals(menu.getType())
                        && java.util.Arrays.stream(paths)
                                .anyMatch(path -> menu.getPath() != null
                                        && (menu.getPath().equals(path)
                                                || menu.getPath().startsWith(path + "/"))));
    }

    public static void check(HttpServletRequest request, UserDTO user) {
        String path = request.getRequestURI();
        if (java.util.Arrays.asList(
                        "/api/current", "/api/chooseTenant", "/api/outLogin", "/api/version", "/api/portal/bootstrap")
                .contains(path)) return;
        String[] parts = path.split("/");
        String group = parts.length > 2 ? parts[2] : "";
        boolean granted;
        switch (group) {
            case "portal":
                if ("/api/portal/sql-terminal/clusters".equals(path)) {
                    PortalSqlGatewayService.requirePermission(user);
                    return;
                }
                throw new PortalFailure(HttpStatus.FORBIDDEN, "Unsupported PORTAL endpoint");
            case "sysConfig":
                if (path.endsWith("/getEditorRuntime") && !page(user, "/datastudio"))
                    throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal page permission required");
                return; // Per-category reads/writes are enforced separately.
            case "system":
            case "monitor":
                granted = Boolean.TRUE.equals(user.getUser().getSuperAdminFlag());
                break;
            case "task":
            case "history":
            case "jobInstance":
            case "savepoints":
            case "scheduler":
                granted = page(user, "/datastudio", "/devops");
                break;
            case "catalogue":
            case "studio":
            case "suggestion":
            case "process":
            case "tools":
                granted = page(user, "/datastudio");
                break;
            case "dashboard":
                granted = page(user, "/dashboard");
                break;
            case "home":
                granted = page(user, "/home");
                break;
            case "cluster":
                granted = page(user, "/registration/cluster/instance");
                break;
            case "clusterConfiguration":
            case "flinkConf":
                granted = page(user, "/registration/cluster/config");
                break;
            case "database":
                granted = page(user, "/registration/datasource");
                break;
            case "document":
                granted = page(user, "/registration/document");
                break;
            case "fragment":
                granted = page(user, "/registration/fragment");
                break;
            case "git":
                granted = page(user, "/registration/gitproject");
                break;
            case "udf":
                granted = page(user, "/registration/udf");
                break;
            case "resource":
                granted = page(user, "/registration/resource");
                break;
            case "alertGroup":
                granted = page(user, "/registration/alert/group");
                break;
            case "alertInstance":
                granted = page(user, "/registration/alert/instance");
                break;
            case "alertTemplate":
                granted = page(user, "/registration/alert/template");
                break;
            case "alertRule":
                granted = page(user, "/registration/alert/rule");
                break;
            case "alertHistory":
                granted = page(user, "/devops");
                break;
            case "user":
                granted = page(user, "/auth/user");
                break;
            case "tenant":
                granted = page(user, "/auth/tenant");
                break;
            case "rowPermissions":
                granted = page(user, "/auth/rowpermissions");
                break;
            case "approval":
                granted = page(user, "/auth/approval");
                break;
            case "log":
                granted = page(user, "/settings/systemlog");
                break;
            case "jar":
                granted = page(user, "/settings/classloaderjars");
                break;
            default:
                granted = false;
        }
        // Workspace selectors reuse native read endpoints. Their native operation annotations
        // still apply; writes do not receive this shared-page exception.
        if (!granted
                && "GET".equals(request.getMethod())
                && page(user, "/datastudio")
                && java.util.Arrays.asList(
                                "cluster",
                                "clusterConfiguration",
                                "database",
                                "fragment",
                                "udf",
                                "resource",
                                "alertGroup",
                                "alertInstance",
                                "alertTemplate",
                                "alertRule")
                        .contains(group)) granted = true;
        if (!granted) throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal page permission required");
    }
}
