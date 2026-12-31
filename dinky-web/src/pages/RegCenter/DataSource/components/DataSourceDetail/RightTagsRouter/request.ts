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

import { getData } from '@/services/api';
import { QueryParams } from './data';

/** Preserve business failures instead of displaying them as an empty table. */
export async function loadTableDetail<T>(url: string, params: Partial<QueryParams>): Promise<T> {
  const result = await getData(url, params);
  if (!result || result.success === false || result.code !== 0 || result.data == null)
    throw new Error(result?.msg || '表信息加载失败，请重试');
  return result.data;
}

export const tableDetailError = (error: any): string =>
  String(error?.info?.msg || error?.message || '表信息加载失败，请重试').slice(0, 1000);
