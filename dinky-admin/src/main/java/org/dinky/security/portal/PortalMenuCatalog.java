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

import org.dinky.data.model.rbac.Menu;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.ObjectMapper;

/** Versioned permission definitions, not local role grants. Generated with the Portal SQL. */
@Component
public class PortalMenuCatalog {
    private final Menu[] definitions;

    public PortalMenuCatalog() {
        try (InputStream input = getClass().getResourceAsStream("/portal-menu-catalog.json")) {
            if (input == null) throw new IllegalStateException("Missing Portal menu catalog");
            definitions = new ObjectMapper().readValue(input, Menu[].class);
        } catch (Exception failure) {
            throw new IllegalStateException("Invalid Portal menu catalog", failure);
        }
    }

    public List<Menu> granted(Set<String> codes) {
        List<Menu> result = new ArrayList<>();
        // Never inherit a parent's grant into its buttons or other descendant operations.
        for (Menu definition : definitions) {
            if (!"M".equals(definition.getType()) && codes.contains("dinky-menu-" + definition.getId())) {
                Menu copy = new Menu();
                org.springframework.beans.BeanUtils.copyProperties(definition, copy);
                copy.setChildren(new ArrayList<>());
                result.add(copy);
            }
        }
        return result;
    }
}
