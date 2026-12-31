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

package org.dinky.mapper;

import org.dinky.data.model.ClusterInstance;
import org.dinky.data.model.FragmentVariable;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

import com.baomidou.mybatisplus.annotation.InterceptorIgnore;

/** Explicit tenant predicates also apply on WebSocket/background threads. */
@Mapper
public interface PortalTerminalMapper {
    @InterceptorIgnore(tenantLine = "true")
    @Select(
            "SELECT id, tenant_id, name, hosts, type, enabled FROM dinky_cluster WHERE id=#{id} AND tenant_id=#{tenant} AND enabled=1")
    ClusterInstance cluster(@Param("id") int id, @Param("tenant") int tenant);

    @InterceptorIgnore(tenantLine = "true")
    @Select(
            "SELECT id, tenant_id, name, hosts, type, enabled FROM dinky_cluster WHERE tenant_id=#{tenant} AND enabled=1 AND type IN ('standalone','yarn-session','kubernetes-session')")
    List<ClusterInstance> clusters(@Param("tenant") int tenant);

    @InterceptorIgnore(tenantLine = "true")
    @Select(
            "SELECT name, fragment_value, tenant_id, enabled FROM dinky_fragment WHERE tenant_id=#{tenant} AND enabled=1")
    List<FragmentVariable> variables(@Param("tenant") int tenant);
}
