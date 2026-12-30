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

export type JvmMemory = { text: string; freePercent: number };

/** LOCAL wraps no-argument topics; PORTAL sends the JVM payload directly. */
export function readJvmMemory(payload: unknown): JvmMemory | undefined {
  if (!payload || typeof payload !== 'object') return;
  const outer = payload as Record<string, unknown>;
  const memory = (outer['none-params'] ?? outer) as Record<string, unknown>;
  if (!memory || typeof memory !== 'object') return;
  const used = memory.heapUsed;
  const max = memory.heapMax ?? memory.max;
  if (
    typeof used !== 'number' ||
    typeof max !== 'number' ||
    !Number.isFinite(used) ||
    !Number.isFinite(max) ||
    used < 0 ||
    max <= 0 ||
    used > max
  )
    return;
  return {
    text: `${(used / 1024 / 1024).toFixed(0)}/${(max / 1024 / 1024).toFixed(0)}M`,
    freePercent: Math.max(0, Math.min(100, (1 - used / max) * 100))
  };
}
