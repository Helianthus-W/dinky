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

import javax.websocket.CloseReason;
import javax.websocket.OnClose;
import javax.websocket.OnError;
import javax.websocket.OnMessage;
import javax.websocket.OnOpen;
import javax.websocket.Session;
import javax.websocket.server.ServerEndpoint;

import org.springframework.stereotype.Component;

import cn.hutool.extra.spring.SpringUtil;

@Component
@ServerEndpoint("/api/ws/portal/global")
public class PortalGlobalWebSocket {
    private PortalConnectionService service() {
        return SpringUtil.getBean(PortalConnectionService.class);
    }

    @OnOpen
    public void open(Session session) throws java.io.IOException {
        if (!SpringUtil.getBean(PortalProperties.class).isPortal()) {
            session.close(new CloseReason(CloseReason.CloseCodes.VIOLATED_POLICY, "PORTAL mode required"));
            return;
        }
        session.setMaxTextMessageBufferSize(16384);
        service().open(session);
    }

    @OnMessage
    public void message(String text, Session session) {
        service().message(session, text);
    }

    @OnClose
    public void close(Session session) {
        if (SpringUtil.getBean(PortalProperties.class).isPortal()) service().remove(session);
    }

    @OnError
    public void error(Session session, Throwable failure) {
        if (SpringUtil.getBean(PortalProperties.class).isPortal()) service().remove(session);
    }
}
