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
import org.dinky.data.result.Result;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

import javax.servlet.http.HttpServletRequest;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import cn.dev33.satoken.annotation.SaIgnore;

@RestController
@RequestMapping("/api")
public class PortalController {
    @Autowired
    private PortalProperties properties;

    @Autowired(required = false)
    private PortalSqlGatewayService terminals;

    @GetMapping("/portal/sql-terminal/clusters")
    public Result<java.util.List<org.dinky.data.model.ClusterInstance>> terminalClusters() {
        PortalRequestContext context = PortalRequestContext.current();
        if (context == null || terminals == null) throw new PortalFailure(HttpStatus.FORBIDDEN, "PORTAL mode required");
        return Result.succeed(terminals.clusters(context));
    }

    @GetMapping("/auth/mode")
    @SaIgnore
    public Result<Map<String, Object>> mode() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("type", properties.getType());
        if (properties.isPortal()) {
            data.put("loginEntry", properties.getPortal().getLoginEntry());
            data.put("logoutUrl", properties.getPortal().getLogoutUrl());
            data.put("globalWebSocketEnabled", true);
            data.put("streamTopics", Arrays.asList("TASK_RUN_INSTANCE", "PROCESS_CONSOLE", "JVM_INFO"));
            data.put("sqlGatewayEnabled", true);
        }
        return Result.succeed(data);
    }

    @GetMapping("/portal/bootstrap")
    @SaIgnore
    public Result<Map<String, Object>> bootstrap(HttpServletRequest request) {
        PortalRequestContext context = PortalRequestContext.current();
        if (context == null) throw new PortalFailure(HttpStatus.FORBIDDEN, "PORTAL mode required");
        UserDTO user = context.getUser();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("account", user.getUser().getUsername());
        data.put("userId", user.getUser().getId());
        data.put("tenantList", user.getTenantList());
        data.put("state", user.getTenantList().isEmpty() ? "ACCESS_NOT_PROVISIONED" : "TENANT_SELECTION_REQUIRED");
        data.put("csrfToken", request.getAttribute("portal.csrf"));
        return Result.succeed(data);
    }
}
