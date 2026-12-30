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

import { API } from './services/data';
import { isPortalMode } from '@/utils/portal';

/**
 * @see https://umijs.org/zh-CN/plugins/plugin-access
 * */
export default function access(initialState: { currentUser?: API.CurrentUser } | undefined) {
  const { currentUser } = initialState ?? {};
  return {
    canAdmin: currentUser && currentUser.user.superAdminFlag,
    canAuth({ path, ...route }: { path: string }) {
      if (
        isPortalMode() &&
        ['/auth/token', '/auth/role', '/auth/menu', '/account'].some((blocked) =>
          path.startsWith(blocked)
        )
      )
        return false;
      if (!isPortalMode() && currentUser && currentUser.user.superAdminFlag) {
        return true;
      }

      if (currentUser && ['/', '/redirect'].includes(path)) return true;

      //TODO根据path判断应用、目录、菜单、按钮，判断返回true,false
      //TODOpath可以是window.location.href、key

      const permitted = (menus: any[]): boolean =>
        menus?.some(
          (item) =>
            (item.type !== 'F' && (item.path === path || item.path?.startsWith(path + '/'))) ||
            permitted(item.children || [])
        );
      return permitted(currentUser?.menuList || []);
    }
  };
}
