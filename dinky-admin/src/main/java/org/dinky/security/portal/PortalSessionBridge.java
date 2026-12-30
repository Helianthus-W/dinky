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

import java.util.Iterator;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

import cn.dev33.satoken.stp.SaLoginModel;
import cn.dev33.satoken.stp.StpUtil;

@Component
public class PortalSessionBridge {
    private static class Entry {
        final String token, csrf;
        final long expires;

        Entry(String token, String csrf, long expires) {
            this.token = token;
            this.csrf = csrf;
            this.expires = expires;
        }
    }

    private final Map<String, Entry> sessions = new ConcurrentHashMap<>();

    public synchronized String csrf(String credential) {
        return entry(PortalIdentityClient.fingerprint(credential) + ":csrf", null).csrf;
    }

    public synchronized void bind(String credential, int user, Integer tenant) {
        String key = PortalIdentityClient.fingerprint(credential) + ":" + user + ":" + tenant;
        Entry value = entry(key, user);
        StpUtil.getStpLogic().setTokenValueToStorage(value.token);
    }

    private Entry entry(String key, Integer user) {
        long now = System.currentTimeMillis();
        Entry current = sessions.get(key);
        if (current != null && current.expires > now) return current;
        Iterator<Map.Entry<String, Entry>> iterator = sessions.entrySet().iterator();
        while (iterator.hasNext()) {
            Map.Entry<String, Entry> item = iterator.next();
            if (item.getValue().expires <= now) {
                if (item.getValue().token != null) StpUtil.logoutByTokenValue(item.getValue().token);
                iterator.remove();
            }
        }
        if (sessions.size() >= 10000)
            throw new PortalFailure(
                    org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "Portal session capacity reached");
        Entry created = new Entry(
                user == null ? null : StpUtil.createLoginSession(user, new SaLoginModel().setTimeout(1800)),
                UUID.randomUUID().toString(),
                now + 1800000);
        sessions.put(key, created);
        return created;
    }

    public synchronized void invalidate(String credential) {
        String prefix = PortalIdentityClient.fingerprint(credential) + ":";
        sessions.entrySet().removeIf(item -> {
            if (!item.getKey().startsWith(prefix)) return false;
            if (item.getValue().token != null) StpUtil.logoutByTokenValue(item.getValue().token);
            return true;
        });
    }
}
