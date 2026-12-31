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

export type HostMenu = {
  code: string;
  name: string;
  router: string;
  pageRefType: number;
  children?: HostMenu[];
};

export type HostProps = {
  container?: HTMLElement;
  contractVersion?: number;
  apiBase?: string;
  assetBase?: string;
  base?: string;
  onRouteChange?: (path: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onAuthRequired?: () => void;
  onLogoutRequest?: () => void;
  onReady?: () => void;
  canLeave?: () => Promise<boolean>;
  onGlobalStateChange?: (callback: (state: any) => void, immediate?: boolean) => void;
  offGlobalStateChange?: () => void;
};

let host: HostProps | undefined;
let latestContext: any;
let epoch = 0;
let controller = new AbortController();
const disposers = new Set<() => void>();
const contextListeners = new Set<(state: any) => void>();
export const isMicroApp = () => !!host;
export const microHost = () => host;
export const appRouteUrl = (path: string) =>
  host ? `${host.base}${path}` : `${window.location.pathname}#${path}`;
export const mountEpoch = () => epoch;
export const mountSignal = () => controller.signal;
export function resetMicroRequests() {
  controller.abort();
  controller = new AbortController();
  epoch++;
}
export const microContainer = () =>
  host?.container?.querySelector<HTMLElement>('#dinky-root') ||
  document.getElementById('dinky-root') ||
  document.body;
export const onMicroDispose = (dispose: () => void) => {
  disposers.add(dispose);
  return () => {
    disposers.delete(dispose);
  };
};
export const onHostContext = (listener: (state: any) => void) => {
  contextListeners.add(listener);
  if (latestContext) listener(latestContext);
  return () => {
    contextListeners.delete(listener);
  };
};

function sameOriginPath(value: string, fallback: string) {
  const url = new URL(value || fallback, window.location.origin);
  if (url.origin !== window.location.origin || url.search || url.hash)
    throw new Error('Dinky 运行地址必须是同源路径');
  return url.pathname.replace(/\/$/, '');
}

export function mountMicroApp(props: HostProps) {
  if (host) unmountMicroApp();
  if (props.contractVersion !== 1 || props.base !== '/realtime')
    throw new Error('不支持的流平台宿主配置');
  epoch++;
  controller = new AbortController();
  host = {
    ...props,
    apiBase: sameOriginPath(props.apiBase || '', '/dinky-api'),
    assetBase: sameOriginPath(props.assetBase || '', '/dinky')
  };
  props.onGlobalStateChange?.((state) => {
    latestContext = state;
    if (state.logout) {
      controller.abort();
      disposers.forEach((dispose) => dispose());
    }
    contextListeners.forEach((listener) => listener(state));
  }, true);
}

export function unmountMicroApp() {
  controller.abort();
  disposers.forEach((dispose) => dispose());
  disposers.clear();
  contextListeners.clear();
  host?.onDirtyChange?.(false);
  host?.offGlobalStateChange?.();
  host = undefined;
  latestContext = undefined;
  epoch++;
}

export const assetUrl = (path: string) => `${host?.assetBase || ''}/${path.replace(/^\.?\//, '')}`;
