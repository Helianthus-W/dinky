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

import { AuthorizedObject, useAccess } from '@/hooks/useAccess';
import { QueryParams } from '@/pages/RegCenter/DataSource/components/DataSourceDetail/RightTagsRouter/data';
import GenSQL from '@/pages/RegCenter/DataSource/components/DataSourceDetail/RightTagsRouter/GenSQL';
import SchemaDesc from '@/pages/RegCenter/DataSource/components/DataSourceDetail/RightTagsRouter/SchemaDesc';
import SQLConsole from '@/pages/RegCenter/DataSource/components/DataSourceDetail/RightTagsRouter/SQLConsole';
import SQLQuery from '@/pages/RegCenter/DataSource/components/DataSourceDetail/RightTagsRouter/SQLQuery';
import { loadTableDetail, tableDetailError } from './request';
import { API_CONSTANTS } from '@/services/endpoints';
import { PermissionConstants } from '@/types/Public/constants';
import { DataSources } from '@/types/RegCenter/data';
import { l } from '@/utils/intl';
import {
  BookOutlined,
  ConsoleSqlOutlined,
  HighlightOutlined,
  SearchOutlined
} from '@ant-design/icons';
import { ProCardTabsProps } from '@ant-design/pro-card/es/typing';
import { ProCard } from '@ant-design/pro-components';
import { Alert, Space } from 'antd';
import React, { useEffect, useState } from 'react';

/**
 * props
 */
type RightTagsRouterProps = {
  rightButtons?: React.ReactNode;
  queryParams: QueryParams;
  tagDisabled?: boolean;
  className?: string;
};

const RightTagsRouter: React.FC<RightTagsRouterProps> = (props) => {
  const access = useAccess();

  const { queryParams, tagDisabled = false, rightButtons, className } = props;
  const [tableInfo, setTableInfo] = useState<Partial<DataSources.Table>>({});
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let current = true;
    setTableInfo({});
    setLoadError('');
    const fetchData = async () => {
      try {
        const result = await loadTableDetail<DataSources.Table>(
          API_CONSTANTS.DATASOURCE_GET_TABLE,
          queryParams
        );
        if (current) setTableInfo(result);
      } catch (error) {
        if (current) setLoadError(tableDetailError(error));
      }
    };
    if (queryParams.id && queryParams.schemaName && queryParams.tableName) {
      fetchData();
    }
    return () => {
      current = false;
    };
  }, [queryParams.id, queryParams.schemaName, queryParams.tableName]);
  // state
  const [activeKey, setActiveKey] = useState('desc');

  // tab list
  const tabList = [
    {
      key: 'desc',
      label: (
        <Space>
          <BookOutlined />
          {l('rc.ds.detail.tag.desc')}
        </Space>
      ),
      children: loadError ? (
        <Alert type='error' showIcon message={loadError} />
      ) : (
        <SchemaDesc queryParams={queryParams} tableInfo={tableInfo} />
      ),
      disabled: tagDisabled,
      auth: PermissionConstants.REGISTRATION_DATA_SOURCE_DETAIL_DESC
    },
    {
      key: 'query',
      label: (
        <Space>
          <SearchOutlined />
          {l('rc.ds.detail.tag.query')}
        </Space>
      ),
      children: <SQLQuery queryParams={queryParams} />,
      disabled: tagDisabled,
      auth: PermissionConstants.REGISTRATION_DATA_SOURCE_DETAIL_QUERY
    },
    {
      key: 'gensql',
      label: (
        <Space>
          <HighlightOutlined />
          {l('rc.ds.detail.tag.gensql')}
        </Space>
      ),
      children: <GenSQL tagDisabled={tagDisabled} queryParams={queryParams} />,
      disabled: tagDisabled,
      auth: PermissionConstants.REGISTRATION_DATA_SOURCE_DETAIL_GENSQL
    },
    {
      key: 'console',
      label: (
        <Space>
          <ConsoleSqlOutlined />
          {l('rc.ds.detail.tag.console')}
        </Space>
      ),
      disabled: true,
      children: <SQLConsole />,
      auth: PermissionConstants.REGISTRATION_DATA_SOURCE_DETAIL_CONSOLE
    }
  ];

  // tab props
  const restTabProps: ProCardTabsProps = {
    activeKey: activeKey,
    type: 'card',
    tabBarExtraContent: rightButtons,
    animated: true,
    onChange: (key: string) => setActiveKey(key),
    items: tabList.filter((item) => AuthorizedObject({ path: item.auth, children: item, access }))
  };

  /**
   * render
   */
  return (
    <ProCard
      className={'schemaTree ' + (className ?? '')}
      size='small'
      bordered
      tabs={{ ...restTabProps }}
    />
  );
};

export default RightTagsRouter;
