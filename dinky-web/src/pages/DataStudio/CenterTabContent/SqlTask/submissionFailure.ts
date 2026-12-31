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

/** Prefer a short actionable error over displaying a server stack trace. */
export function submissionFailure(result: any, dialect = '', statement = ''): string {
  const message =
    result?.msg ||
    result?.message ||
    result?.info?.msg ||
    result?.info?.errorMessage ||
    '作业提交失败，请检查服务端日志';
  if (/ParserException|SQLSyntaxErrorException|syntax error/i.test(message)) {
    const hint =
      dialect.toLowerCase() === 'mysql' && /\bshow\s+databases\s*\(\s*\)/i.test(statement)
        ? '。MySQL 查看数据库请使用 SHOW DATABASES;（不带括号）'
        : '';
    return `SQL 语法解析失败：${String(message).slice(0, 500)}${hint}`;
  }
  return String(message).slice(0, 1000);
}
