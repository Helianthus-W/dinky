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

import { Alert, Button, Card, Select, Space, Typography } from 'antd';
import { useState } from 'react';
import { useModel } from '@umijs/max';
import { portalBootstrap, setPortalTenant, portalLogout } from '@/utils/portal';

export default function PortalGate({ error }: { error?: string }) {
  const { refresh } = useModel('@@initialState');
  const bootstrap = portalBootstrap();
  const [tenant, setTenant] = useState<number>();
  const [failure, setFailure] = useState('');
  return (
    <div style={{ padding: 48, maxWidth: 700, margin: 'auto' }}>
      <Card title='实时计算'>
        <Space direction='vertical' style={{ width: '100%' }}>
          <Typography.Text>{bootstrap?.account}</Typography.Text>
          {error || failure ? <Alert type='error' message={error || failure} /> : null}
          {bootstrap?.tenantList.length ? (
            <>
              <Typography.Text>请选择 Dinky 租户</Typography.Text>
              <Select
                style={{ width: '100%' }}
                value={tenant}
                onChange={setTenant}
                options={bootstrap.tenantList.map((t) => ({ value: t.id, label: t.tenantCode }))}
              />
              <Button
                type='primary'
                disabled={!tenant}
                onClick={() => {
                  if (tenant) {
                    setPortalTenant(tenant);
                    refresh().catch((e) => setFailure(e.message));
                  }
                }}
              >
                进入
              </Button>
            </>
          ) : !error ? (
            <Alert type='info' message='尚未开通访问权限，请联系 Dinky 管理员分配租户和角色。' />
          ) : null}
          <Space>
            <Button onClick={() => refresh().catch((e) => setFailure(e.message))}>重新加载</Button>
            <Button onClick={() => portalLogout().catch((e) => setFailure(e.message))}>
              退出基座
            </Button>
          </Space>
        </Space>
      </Card>
    </div>
  );
}
