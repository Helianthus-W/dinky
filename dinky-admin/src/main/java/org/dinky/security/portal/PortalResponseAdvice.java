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

import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import lombok.RequiredArgsConstructor;

/** Prevent old controllers from returning credentials in PORTAL responses. */
@ControllerAdvice
@RequiredArgsConstructor
public class PortalResponseAdvice implements ResponseBodyAdvice<Object> {
    private final PortalProperties properties;
    private final ObjectMapper json;

    @org.springframework.web.bind.annotation.ExceptionHandler(PortalFailure.class)
    public org.springframework.http.ResponseEntity<org.dinky.data.result.Result<Object>> failure(
            PortalFailure failure) {
        return org.springframework.http.ResponseEntity.status(failure.getStatus())
                .body(org.dinky.data.result.Result.of(null, failure.getStatus().value(), failure.getMessage()));
    }

    public boolean supports(MethodParameter parameter, Class<? extends HttpMessageConverter<?>> converter) {
        return properties.isPortal()
                && org.springframework.http.converter.json.MappingJackson2HttpMessageConverter.class.isAssignableFrom(
                        converter);
    }

    public Object beforeBodyWrite(
            Object body,
            MethodParameter parameter,
            MediaType mediaType,
            Class<? extends HttpMessageConverter<?>> converter,
            ServerHttpRequest request,
            ServerHttpResponse response) {
        JsonNode tree = json.valueToTree(body);
        scrub(tree);
        return tree;
    }

    private void scrub(JsonNode node) {
        if (node == null) return;
        if (node.isObject()) {
            ObjectNode object = (ObjectNode) node;
            // Match user-shaped objects only; data source passwords have separate existing behavior.
            if (object.has("username") && object.has("userType")) object.remove("password");
            object.remove("tokenInfo");
            object.remove("saTokenInfo");
            if (object.has("loginType") && object.has("tokenName")) object.remove("tokenValue");
        }
        node.elements().forEachRemaining(this::scrub);
    }
}
