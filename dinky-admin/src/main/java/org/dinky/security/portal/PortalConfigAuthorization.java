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
import org.dinky.data.model.rbac.Menu;

import javax.servlet.http.HttpServletRequest;

import org.springframework.http.HttpStatus;

/** Global settings use explicit Portal permissions, not the local administrator flag. */
public final class PortalConfigAuthorization {
    private PortalConfigAuthorization() {}

    static String permission(String type) {
        if (type == null) return "";
        String group = type.replaceFirst("^sys\\.", "").split("\\.", 2)[0];
        if ("env".equals(group)) group = "dinky";
        if ("dolphinscheduler".equals(group)) group = "ds";
        if (!java.util.Arrays.asList("dinky", "ds", "flink", "maven", "ldap", "metrics", "resource", "approval")
                .contains(group)) return "";
        return "settings:globalsetting:" + group;
    }

    public static boolean mayRead(UserDTO view, String type) {
        if (isBaseAdministrator(view)) return true;
        String required = permission(type);
        return !required.isEmpty() && has(view, required);
    }

    static boolean has(UserDTO view, String permission) {
        return view.getMenuList().stream().map(Menu::getPerms).anyMatch(permission::equals);
    }

    public static boolean isBaseAdministrator(UserDTO view) {
        PortalRequestContext context = PortalRequestContext.current();
        return context != null
                && context.getUser().getUser().getId().equals(view.getUser().getId())
                && (context.getIdentity().getType() == 0
                        || context.getIdentity().getType() == 1)
                && context.getIdentity().getGrantedCodes().contains("dinky-realtime");
    }

    public static void check(HttpServletRequest request, UserDTO view) {
        if (request.getRequestURI().endsWith("/getConfigByType") && !mayRead(view, request.getParameter("type")))
            throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal configuration view permission required");
    }

    public static void checkWrite(String key) {
        PortalRequestContext context = PortalRequestContext.current();
        if (context == null) return; // LOCAL keeps the native permission annotations.
        if (isBaseAdministrator(context.getUser())) return;
        String required = permission(key);
        if (required.isEmpty() || !has(context.getUser(), required + ":edit"))
            throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal configuration edit permission required");
    }
}
