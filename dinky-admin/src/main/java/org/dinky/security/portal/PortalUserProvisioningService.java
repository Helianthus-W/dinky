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
import org.dinky.data.dto.UserDTO;
import org.dinky.data.model.rbac.Tenant;
import org.dinky.data.model.rbac.User;
import org.dinky.data.model.rbac.UserTenant;
import org.dinky.mapper.TenantMapper;
import org.dinky.mapper.UserMapper;
import org.dinky.mapper.UserTenantMapper;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.springframework.beans.BeanUtils;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class PortalUserProvisioningService {
    private final UserMapper users;
    private final UserTenantMapper memberships;
    private final TenantMapper tenants;
    private final PortalMenuCatalog portalMenus;
    private final TransactionTemplate transactions;
    private final Object[] locks = new Object[64];

    public PortalUserProvisioningService(
            UserMapper users,
            UserTenantMapper memberships,
            TenantMapper tenants,
            PortalMenuCatalog portalMenus,
            PlatformTransactionManager manager) {
        this.users = users;
        this.memberships = memberships;
        this.tenants = tenants;
        this.portalMenus = portalMenus;
        this.transactions = new TransactionTemplate(manager);
        Arrays.setAll(locks, i -> new Object());
    }

    public User resolve(PortalIdentity identity) {
        synchronized (locks[Math.floorMod(identity.getAccount().hashCode(), locks.length)]) {
            return transactions.execute(status -> {
                List<User> found = users.findPortalAccounts(identity.getAccount());
                if (found.size() > 1)
                    throw new PortalFailure(HttpStatus.CONFLICT, "Duplicate Dinky account; contact administrator");
                if (!found.isEmpty()) {
                    User user = found.get(0);
                    if (!identity.getAccount().equals(user.getUsername()))
                        throw new PortalFailure(HttpStatus.CONFLICT, "Dinky account case differs");
                    if (Boolean.TRUE.equals(user.getIsDelete()) || !Boolean.TRUE.equals(user.getEnabled()))
                        throw new PortalFailure(HttpStatus.FORBIDDEN, "Dinky access suspended");
                    return user;
                }
                User user = new User();
                user.setUsername(identity.getAccount());
                user.setNickname(identity.getAccount());
                user.setUserType(2);
                user.setEnabled(true);
                user.setIsDelete(false);
                user.setSuperAdminFlag(false);
                user.setPassword(null);
                users.insert(user);
                if (user.getId() == null || user.getId() <= 1)
                    throw new PortalFailure(
                            HttpStatus.CONFLICT, "Initialize Dinky administrator before PORTAL provisioning");
                return user;
            });
        }
    }

    public UserDTO view(User stored, Integer tenantId, PortalIdentity identity) {
        User user = new User();
        BeanUtils.copyProperties(stored, user);
        user.setPassword(null);
        // PORTAL administration is explicitly granted by Portal, never inferred from a local ID/role.
        user.setSuperAdminFlag(identity.getGrantedCodes().contains("dinky-platform-admin"));
        UserDTO view = new UserDTO();
        view.setUser(user);
        view.setRoleList(new ArrayList<>());
        view.setMenuList(new ArrayList<>());
        view.setTenantList(new ArrayList<>());
        view.setTokenInfo(null);
        for (UserTenant membership : memberships.getUserTenantByUserId(user.getId())) {
            Tenant tenant = tenants.selectById(membership.getTenantId());
            if (tenant != null && !Boolean.TRUE.equals(tenant.getIsDelete()))
                view.getTenantList().add(tenant);
        }
        if (tenantId == null) return view;
        Tenant selected = view.getTenantList().stream()
                .filter(t -> tenantId.equals(t.getId()))
                .findFirst()
                .orElseThrow(() -> new PortalFailure(HttpStatus.FORBIDDEN, "Dinky tenant membership required"));
        view.setCurrentTenant(selected);
        TenantContextHolder.set(tenantId);
        if (!identity.getGrantedCodes().contains("dinky-realtime"))
            throw new PortalFailure(HttpStatus.FORBIDDEN, "Portal realtime access required");
        view.setMenuList(portalMenus.granted(identity.getGrantedCodes()));
        return view;
    }
}
