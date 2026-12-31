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

import { isMicroApp, microHost, mountEpoch, mountSignal } from './microApp';

type AuthMode = {
  type: 'LOCAL' | 'PORTAL';
  loginEntry?: string;
  logoutUrl?: string;
  globalWebSocketEnabled?: boolean;
  sqlGatewayEnabled?: boolean;
};
export type PortalBootstrap = {
  account: string;
  userId: number;
  state: string;
  csrfToken: string;
  tenantList: { id: number; tenantCode: string }[];
};

let mode: AuthMode = { type: 'LOCAL' };
let csrf = '';
let bootstrap: PortalBootstrap | undefined;
let navigating = false;
const tenantKey = 'dinky.portal.tenant';
const sessionEndListeners = new Set<() => void>();
export const onPortalSessionEnd = (listener: () => void) => {
  sessionEndListeners.add(listener);
  return () => {
    sessionEndListeners.delete(listener);
  };
};
const endPortalSessions = () => sessionEndListeners.forEach((listener) => listener());

export const isPortalMode = () => mode.type === 'PORTAL';
export const portalMode = () => mode;
export const portalBootstrap = () => bootstrap;
export const portalCsrf = () => csrf;
export const portalTenant = () => sessionStorage.getItem(tenantKey) || '';
export const setPortalTenant = (id: number | string) => {
  if (portalTenant() !== String(id)) endPortalSessions();
  sessionStorage.setItem(tenantKey, String(id));
};

export function portalDirtyChanged(dirty: boolean) {
  microHost()?.onDirtyChange?.(dirty);
}

export function apiUrl(path: string): string {
  const base =
    microHost()?.apiBase || (window.location.pathname.startsWith('/realtime') ? '/dinky-api' : '');
  if (path.startsWith('./api/') || path.startsWith('./openapi/')) path = path.slice(1);
  if (path.startsWith('api/') || path.startsWith('openapi/')) path = '/' + path;
  return path.startsWith('/api/') || path.startsWith('/openapi/') ? base + path : path;
}

export function portalSqlTerminalUrl(clusterId: number, columns: number, rows: number) {
  const url = new URL(apiUrl('/api/ws/portal/sql-gateway'), window.location.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('tenantId', portalTenant());
  url.searchParams.set('clusterId', String(clusterId));
  url.searchParams.set('cols', String(columns));
  url.searchParams.set('rows', String(rows));
  return url.toString();
}

export function resetPortal() {
  endPortalSessions();
  mode = { type: 'LOCAL' };
  csrf = '';
  bootstrap = undefined;
  navigating = false;
}

export function portalAuthenticationRequired() {
  endPortalSessions();
  if (navigating) return;
  navigating = true;
  sessionStorage.removeItem(tenantKey);
  if (isMicroApp()) microHost()?.onAuthRequired?.();
  else window.location.assign(mode.loginEntry || '/portal');
}

async function read(path: string): Promise<any> {
  const response = await fetch(apiUrl(path), {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: isMicroApp() ? mountSignal() : undefined,
    headers: {
      Accept: 'application/json',
      'X-Dinky-Tenant-Id': portalTenant(),
      'X-Dinky-CSRF': csrf
    }
  });
  if (response.status === 401) {
    portalAuthenticationRequired();
    throw new Error('请先登录基座');
  }
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.msg || '服务暂不可用，请重试');
  return result.data;
}

export async function initializePortal() {
  const currentEpoch = mountEpoch();
  const resolvedMode = await read('/api/auth/mode');
  if (currentEpoch !== mountEpoch()) throw new Error('流平台实例已切换');
  mode = resolvedMode;
  if (mode.type !== 'LOCAL' && mode.type !== 'PORTAL') throw new Error('不支持的认证模式');
  if (!isPortalMode()) return;
  const resolvedBootstrap = await read('/api/portal/bootstrap');
  if (currentEpoch !== mountEpoch()) throw new Error('流平台实例已切换');
  bootstrap = resolvedBootstrap;
  if (!bootstrap) throw new Error('无法加载当前用户');
  csrf = bootstrap.csrfToken;
  const previous = sessionStorage.getItem('dinky.portal.account');
  if (previous !== bootstrap.account) sessionStorage.removeItem(tenantKey);
  sessionStorage.setItem('dinky.portal.account', bootstrap.account);
  if (!bootstrap.tenantList.some((t) => String(t.id) === portalTenant()))
    sessionStorage.removeItem(tenantKey);
  if (!portalTenant() && bootstrap.tenantList.length === 1)
    setPortalTenant(bootstrap.tenantList[0].id);
}

export const readPortalUser = () => read('/api/current');

export async function portalLogout() {
  endPortalSessions();
  await fetch(apiUrl('/api/outLogin'), {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { 'X-Dinky-CSRF': csrf }
  }).catch(() => undefined);
  sessionStorage.removeItem(tenantKey);
  if (isMicroApp()) {
    microHost()?.onLogoutRequest?.();
    return;
  }
  const response = await fetch(mode.logoutUrl || '/dlite-portal/portal/portal-logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' }
  });
  // Existing Portal logout may answer business 401 after removing the session.
  if (!response.ok) throw new Error('基座退出失败，请重试');
  window.location.assign(mode.loginEntry || '/portal');
}
