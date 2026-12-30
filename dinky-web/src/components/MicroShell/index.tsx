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

import { Fragment, useEffect, useRef, useState } from 'react';
import { ConfigProvider, Select, Space, theme } from 'antd';
import { getDvaApp, setLocale, useModel } from '@umijs/max';
import { StyleProvider } from 'antd-style';
import { microContainer, microHost, onHostContext, resetMicroRequests } from '@/utils/microApp';
import { portalBootstrap, portalDirtyChanged, setPortalTenant } from '@/utils/portal';
import PortalGate from '@/components/PortalGate';

export default function MicroShell({ children }: { children: React.ReactNode }) {
  const { initialState, refresh } = useModel('@@initialState');
  const [dark, setDark] = useState(false);
  const [switching, setSwitching] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = workspace.current;
    if (!element) return;
    const resize = () =>
      element.style.setProperty('--dinky-workspace-height', `${element.clientHeight}px`);
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, []);
  useEffect(
    () =>
      onHostContext((state) => {
        setDark(['dark', 'realDark'].includes(state.theme));
        const locale = String(state.language || '').replace('_', '-');
        if (['zh-CN', 'en-US'].includes(locale)) setLocale(locale, false);
      }),
    []
  );
  useEffect(() => {
    microHost()?.onReady?.();
  }, [initialState?.currentUser]);
  const tenants = portalBootstrap()?.tenantList || [];
  return (
    <StyleProvider container={microContainer()}>
      <ConfigProvider
        getPopupContainer={microContainer}
        theme={{ algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm }}
      >
        <div className='dinky-micro-app'>
          {initialState?.currentUser && tenants.length > 0 && (
            <div className='dinky-context-bar'>
              <Space>
                <span>Dinky 租户</span>
                <Select
                  loading={switching}
                  disabled={switching}
                  style={{ minWidth: 150 }}
                  value={initialState.currentUser.currentTenant?.id}
                  options={tenants.map((t) => ({ value: t.id, label: t.tenantCode }))}
                  onChange={async (id) => {
                    // The host owns navigation confirmation; switching uses the same dirty guard.
                    if (!(await microHost()?.canLeave?.())) return;
                    setSwitching(true);
                    portalDirtyChanged(false);
                    resetMicroRequests();
                    getDvaApp()?._store?.dispatch({ type: 'dinky/resetContext' });
                    setPortalTenant(id);
                    try {
                      await refresh();
                    } finally {
                      setSwitching(false);
                    }
                  }}
                />
              </Space>
            </div>
          )}
          <div className='dinky-workspace' ref={workspace}>
            <Fragment
              key={`${initialState?.currentUser?.user?.id}:${initialState?.currentUser?.currentTenant?.id}`}
            >
              {!switching &&
                (initialState?.currentUser ? (
                  children
                ) : (
                  <PortalGate error={initialState?.portalError} />
                ))}
            </Fragment>
          </div>
        </div>
      </ConfigProvider>
    </StyleProvider>
  );
}
