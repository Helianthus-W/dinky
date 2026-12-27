# Dinky 统一登录鉴权落地方案

| 项 | 内容 |
|---|---|
| 版本 | v1.0 |
| 日期 | 2026-12-27 |
| 状态 | 服务平面已验证；用户平面待实施 |
| 适用 | Dinky 1.3.0-SNAPSHOT 以 qiankun 子应用接入基座（CAS + Spring Cloud Gateway），并与已部署的 DolphinScheduler 3.2.2 协同 |
| 说明 | 本地集成设计文档，非上游 Dinky 贡献内容，请勿随 PR 提交 |

---

## 1. 背景与目标

### 1.1 背景
- 应用层前端为 **qiankun（乾坤）微前端**，Dinky 需以**子应用**方式接入现有基座。
- 基座已有统一登录认证体系（**CAS**，并前置 **Spring Cloud Gateway**）。
- **DolphinScheduler 3.2.2 已对接基座认证**；Dinky 通过推送 `DINKY` 任务节点与 DS 协同调度。
- Flink 运行于 **YARN Session（宿主机部署）**，两个共享算力池的 session（stream / adhoc）。

### 1.2 目标
1. **统一认证**：所有子应用（DS、Dinky）统一走基座登录；已通过基座认证后跳转/加载子应用**免二次登录**。
2. **前台**：复用基座会话（cookie），子应用无感获取 Dinky 身份。
3. **后台**：DS 定时任务、服务间回调**不依赖 cookie**，使用独立服务凭证。
4. **解耦**：用户登出不影响调度；调度凭证不依赖任何人类会话。

### 1.3 核心设计原则
> **一个身份源（基座），两个认证平面（用户交互 / 服务间），凭证彻底解耦。**
> 基座负责"你是谁"（认证）；Dinky/DS 负责"你能干什么"（鉴权）。

---

## 2. 现状与验证结论

### 2.1 Dinky 认证机制现状（代码事实）

| 维度 | 现状 | 代码位置 |
|---|---|---|
| 框架 | Sa-Token（非 Spring Security） | `dinky-admin/.../configure/SaTokenConfigure.java` |
| Token 名 | `dinky-token` | `application.yml` `sa-token.token-name` |
| 读取方式 | **cookie + header + 请求参数** 均认 | `sa-token.is-read-cookie/header=true` |
| 会话 | `timeout=36000`(10h)、`is-concurrent=false`(同账号互踢)、`is-share=true` | `application.yml` |
| 存储 | 默认内存（可改 Redis） | Sa-Token `SaTokenDao` |
| 路由守卫 | `SaInterceptor` 拦 `/api/**`、`/openapi/**`；白名单 `/api/login`、`/api/version` 等 | `configure/AppConfig.java:77-89` |
| openapi 鉴权 | `APIController` 类级 `@SaCheckLogin` | `controller/APIController.java:69` |
| 回调租户 | `submitTask` 内 `initTenantByTaskId(id)` 自动推导，**无需 cookie** | `controller/APIController.java:85` |
| 鉴权扩展点 | `PermissionService implements StpInterface`（admin=`*`，其余角色→菜单权限） | `security/PermissionService.java:41` |
| 登录链路 | `POST /api/login` → LDAP/本地(MD5) → `StpUtil.login(userId)` → 下发 token | `service/impl/UserServiceImpl.java:183` |
| ⚠️ API Token | `dinky_sys_token` 表 + `TokenController` 存在，但 `buildToken` 仅生成串、`saveOrUpdateSysToken` 仅落库，**未建立 Sa-Token 登录会话**（"权限和租户暂未接入"） | `controller/TokenController.java:131`、`service/impl/TokenServiceImpl.java` |

### 2.2 服务平面验证记录（已通过）

环境：Dinky 1.3.0-SNAPSHOT，本地 `:8888`，PostgreSQL，账号 `admin/dinky123!@#`。

| # | 验证项 | 命令核心 | 结果 | 结论 |
|---|---|---|---|---|
| 1 | 后端存活 | `GET /api/version` | 200，`1.3.0`，7ms | ✅ |
| 2 | DB 读取 | `GET /api/sysConfig/getNeededCfg` | 200，5ms | ✅ |
| 3 | openapi 无凭证 | `GET /openapi/version`（无 token） | 401 `code:7 未能读取到有效 Token` | ✅ 守卫强制鉴权 |
| 4 | 登录取 token | `POST /api/login` | 200，0.37s；响应头 `dinky-token`；`Set-Cookie Max-Age=36000` | ✅ header+cookie 双下发 |
| 5 | **纯 header（无 cookie）** | `GET /openapi/version` + `dinky-token` 头 | 200 | ✅ **服务间可纯 header 认证** |
| 6 | 纯 cookie（无 header） | `GET /openapi/version` + `Cookie` | 200 | ✅ 用户平面 cookie 可用 |
| 7 | 无效 token | `GET /openapi/version` + 假 token | 401 `Invalid Token` | ✅ 拒绝伪造 |
| 8 | **DS 回调正向** | `POST /openapi/submitTask {id:99999}` + header token | 200 `code:1 Task Not Exist` | ✅ **鉴权通过，进入业务逻辑** |
| 9 | DS 回调负向 | `POST /openapi/submitTask {id:99999}` 无 token | 401 `Can Not Read Token` | ✅ 无凭证被拒 |

> 用不存在 ID 是为干净验证"鉴权边界"（通过鉴权后报业务错而非 401），避免触发真实作业。

### 2.3 关键结论与约束
1. **服务平面可行**：同一 Sa-Token token，header（机器）与 cookie（人）均可通过 `/openapi` 鉴权；回调无需 cookie。
2. **API Token 功能未完整**：不能直接用 `TokenController.buildToken` 签发的 token 过 `/openapi`（未建立会话）。短期用**服务账号会话 token**，长期补 **API-Token Filter**。
3. **同账号互踢**：`is-concurrent=false`，服务账号必须与人类账号分离。
4. **会话默认内存**：生产多实例/重启需改 Redis。

---

## 3. 总体架构

### 3.1 两平面模型

| | 用户平面（前台交互） | 服务平面（DS 定时/回调） |
|---|---|---|
| 主体 | 人（浏览器） | 机器（DS Worker → Dinky） |
| 凭证 | 基座会话 → 换取的 `dinky-token`（header） | 服务账号长效 `dinky-token`（header） |
| 生命周期 | 随基座登录/登出 | 长期，独立于任何用户 |
| 失效后果 | 用户重新登录 | 定时任务失败（故必须独立） |

### 3.2 架构图

```
                  ┌─────────────────────────────────────────────┐
                  │  基座 (CAS + Spring Cloud Gateway)            │
                  │  统一身份源 IdP + 统一入口网关                 │
                  └───────────────┬─────────────────────────────┘
        用户平面(人/浏览器)         │           服务平面(机器)
   基座cookie → 网关校验            │      DS Worker 定时触发
        → 换取 dinky-token          │      header: dinky-token=服务token
        │                          │           │
   ┌────▼──────┐  ┌───────────┐    │     ┌─────▼───────────┐
   │ Dinky 子应用│  │ DS(已接基座) │    │     │ Dinky /openapi   │
   │ (qiankun)  │  └───────────┘    │     │ submitTask       │
   └───────────┘                   │     └─────┬───────────┘
                                   │           ▼ Flink YARN Session
```

---

## 4. 用户平面详细设计（前台免登）

### 4.1 认证流程

```
1. 用户访问基座 → 基座 CAS 登录 → 基座会话 cookie
2. 加载 Dinky 子应用 → 请求经 Spring Cloud Gateway
3. 网关全局 Filter 校验基座会话；未登录 → 跳基座登录
4. 网关调 Dinky POST /api/sso/login（携带基座身份断言 + 网关签名）
5. Dinky 校验断言 → 映射/自动创建用户 → 绑定租户/角色 → StpUtil.login → 返回 dinky-token
6. 子应用用 header dinky-token 调 /api/**；401 → 通知基座重新认证（不跳 Dinky 登录页）
```

### 4.2 Dinky SSO 入口（新增）

**接口契约** `POST /api/sso/login`（`@SaIgnore`，加入 `AppConfig` 白名单）：

请求（由网关签发，含防伪造签名）：
```json
{
  "baseUserId": "u1001",
  "username": "zhangsan",
  "nickname": "张三",
  "orgCode": "dept-data",
  "roles": ["data_dev"],
  "timestamp": 1735315200000,
  "nonce": "随机串",
  "sign": "HMAC-SHA256(共享密钥, 规范化串)"
}
```

响应：
```json
{ "code": 0, "data": { "dinkyToken": "xxxx", "userId": 12, "tenantId": 3 } }
```

**安全约束（必须）**：
- 仅信任网关：校验 `sign`（HMAC 共享密钥）+ `timestamp` 时效（如 ±5min）+ `nonce` 防重放；或叠加内网 IP 白名单。
- 该入口**不对公网暴露**，只允许网关网段访问。
- 共享密钥走密钥管理，不硬编码。

**处理逻辑（新增 `SsoController` + `SsoService`）**：
```
校验签名/时效/nonce
 → 查身份映射表 base_user_id → dinky_user_id
 → 不存在：自动创建 Dinky 用户（用户名/昵称来自断言）+ 绑定租户 + 授予角色
 → StpUtil.login(dinkyUserId)
 → 返回 dinky-token + userId + tenantId
```

### 4.3 身份映射（新增表）

```sql
CREATE TABLE dinky_sso_user_mapping (
    id            SERIAL PRIMARY KEY,
    base_user_id  VARCHAR(64)  NOT NULL UNIQUE,   -- 基座用户ID
    dinky_user_id INT          NOT NULL,          -- Dinky 用户ID
    base_org_code VARCHAR(64),                    -- 基座组织 → Dinky 租户
    dinky_tenant_id INT,
    create_time   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    update_time   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

- 组织→租户、角色→Dinky 角色的映射规则可配置化（配置表或系统配置）。
- admin 保留为超级管理员（应急通道），不走 SSO。

### 4.4 网关改造（Spring Cloud Gateway）

- **全局认证 Filter**：校验基座 CAS 会话/ticket；未登录统一跳基座。
- **Dinky token 换取路由**：对 Dinky 子应用请求，调 `/api/sso/login` 换取 `dinky-token` 并下发给前端（或由前端挂载时主动换取）。
- **（可选）DS 回调注入**：对来自 DS Worker 网段、目标 Dinky `/openapi` 的请求注入服务 token（见 5.2 备选）。

### 4.5 qiankun 子应用改造（dinky-web，Umi Max）

1. 启用 qiankun slave：`qiankun: { slave: {} }`；配置运行时 `publicPath`、router base（与基座 activeRule 对齐）、`bootstrap/mount/unmount` 生命周期。
2. **请求层**：子应用挂载时经网关换取 `dinky-token`，统一以 **header `dinky-token`** 发请求（已验证可行，规避跨域 cookie）。
3. **401 改造**：修改 `src/requestErrorConfig.ts` 与 `src/app.tsx`——运行于 qiankun 时**不 `history.push(loginPath)`**，改为通知基座重新认证。
4. **布局适配**：隐藏 Dinky 自带 header/sidebar，由基座提供统一 chrome。
5. **样式隔离**：开启 qiankun 样式沙箱，避免 antd 全局样式污染基座。

### 4.6 登出联动
- 基座登出 → 网关/基座调 Dinky 撤销接口 → `StpUtil.logoutByTokenValue(token)`（或 `kickout`）使 Dinky token 失效。
- 子应用收到 401 → 清理本地 token → 通知基座。

---

## 5. 服务平面详细设计（DS 调度回调，已验证）

### 5.1 服务账号与长效 token
- 建专用账号 `ds-scheduler`，绑定租户，授予**最小角色**（仅任务提交相关权限），与人类账号分离（规避 `is-concurrent=false` 互踢）。
- 取长效 token：
  - **短期**：服务账号登录取会话 token，将 Sa-Token `timeout` 调长（或 `-1` 永不过期）。
  - **长期**：见 5.4 API-Token Filter。

### 5.2 DS Dinky 任务插件配置
- Dinky 推送的任务类型为 `DINKY`（`SchedulerServiceImpl.TASK_TYPE`），任务参数 `{taskId, address=Dinky地址}`。
- DS Worker 执行 DINKY 任务 → 回调 Dinky `POST /openapi/submitTask`，**header 带 `dinky-token=<服务token>`**。
- **待确认**：DS 3.2.2 Dinky 任务插件是否有 token 配置项。
  - 若有：直接配置服务 token。
  - 若无（备选）：在 Dinky `/openapi` 前置网关，对来自 DS Worker 网段的请求**注入服务 token**。
- 租户无需 cookie：`submitTask` 内 `initTenantByTaskId` 自动推导（已验证）。
- `dinkyAddr` 必须填 **DS Worker 可达**的 Dinky 地址（勿填 localhost）。

### 5.3 回调链路

```
Dinky 数据开发: 保存 → 上线 → 推送 (DINKY 任务节点入 DS)
DS: 上线工作流 → 定时/手动触发
DS Worker: 执行 DINKY 任务
   → POST {dinkyAddr}/openapi/submitTask  header: dinky-token=服务token  body:{id:taskId}
Dinky: 鉴权通过 → initTenantByTaskId → 提交 Flink 作业到 YARN Session
```

### 5.4 API-Token Filter（P3 加固）
- 现状：`dinky_sys_token` 仅存储元数据，未接鉴权。
- 新增 Filter（置于 `SaInterceptor` 之前，匹配 `/openapi/**`）：
  ```
  读取 header dinky-token
   → 查 dinky_sys_token（校验存在/未过期/启用）
   → 取其 userId/roleId/tenantId
   → 建立 Sa-Token 服务登录会话（StpUtil.login(userId, ...)/setTokenValue）
   → 放行；失败 → 401
  ```
- 收益：机器凭证独立签发、可设有效期/ scope /轮换，不借用人类会话。

---

## 6. 鉴权与租户/角色映射

| 基座 | Dinky | 落点 |
|---|---|---|
| 用户 | Dinky User（自动创建 + 映射表） | SSO 入口 |
| 组织/部门 | Tenant | SSO 入口绑定 |
| 角色 | Role + 菜单权限 | `PermissionService(StpInterface)` |
| admin | 超级管理员（应急，不走 SSO） | — |

- 扩展 `PermissionService.getPermissionList/getRoleList`，将基座角色映射为 Dinky 菜单权限。
- 多租户数据隔离由 `TenantInterceptor` + MyBatis `TenantLineInnerInterceptor` 保障（已有）。

---

## 7. 凭证生命周期与安全基线

| 项 | 要求 |
|---|---|
| 用户 token | 跟随基座会话；基座登出联动撤销 Dinky token |
| 服务 token | 长期、独立保管（密钥管理）、最小权限、定期轮换 |
| 账号隔离 | 服务账号与人类账号分离（`is-concurrent=false` 互踢） |
| 会话存储 | Sa-Token 改 **Redis**（多实例/重启不丢会话） |
| 传输 | 全链路 HTTPS |
| 日志 | token 不落日志；SSO 入口审计 |
| 防伪造 | SSO 入口 HMAC 签名 + 时效 + nonce + 内网白名单 |

---

## 8. 分阶段落地计划与验收标准

| 阶段 | 内容 | 验收标准 | 依赖 |
|---|---|---|---|
| **P1 服务平面**（机制已验证） | 建 `ds-scheduler` → 取长效 token → 配 DS Dinky 插件 → 推一个任务跑通调度回调 | DS 定时触发 → Dinky `/openapi/submitTask` 鉴权通过 → Flink 作业提交到 YARN Session 成功 | DS 插件 token 配置 |
| **P2 用户平面 SSO** | Dinky SSO 入口 + 映射表 → 网关对接 → qiankun 改造 → 免登联调 | 基座登录后加载 Dinky 子应用免二次登录；header token 调 `/api` 正常；401 回基座 | 基座 CAS 协议细节 |
| **P3 加固** | API-Token Filter、Redis 会话、登出联动、审计 | 服务 token 独立签发/过期/轮换；重启会话不丢；登出联动失效 | — |

---

## 9. 改造清单

**Dinky 后端**
- 新增 `SsoController` / `SsoService`（`/api/sso/login`）+ 身份映射表 `dinky_sso_user_mapping`。
- `AppConfig` 白名单加入 `/api/sso/login`。
- 扩展 `PermissionService`（角色映射）。
- （P3）新增 `ApiTokenFilter`；Sa-Token Redis 配置。
- （P3）登出撤销接口。

**Dinky 前端（dinky-web）**
- qiankun slave 配置 + 生命周期 + publicPath/router base。
- 请求层 token 注入（header）。
- `requestErrorConfig.ts` / `app.tsx` 401 改造。
- layout 适配 + 样式沙箱。

**网关（Spring Cloud Gateway）**
- 统一认证 Filter + Dinky token 换取路由 +（可选）DS 回调 token 注入。

**DS**
- Dinky 任务插件配置 Dinky 服务 token（或经注入网关）。

---

## 10. 风险与待确认事项

1. **DS 3.2.2 Dinky 任务插件如何携带 Dinky token**（插件代码在 DS 侧）——决定 P1 是否需加注入网关。
2. **API-Token 功能未完整**（已验证）——P1 先用服务账号会话 token，P3 补 Filter。
3. **基座 CAS 具体协议**（CAS 3.0 / OAuth2 / 自研 ticket）——决定网关与 SSO 入口断言格式。
4. **网络可达**：网关、DS Worker → Dinky；`dinkyAddr` 填 DS 可达地址。
5. **YARN Session 地址漂移**：Dinky session 提交直连 JobManager REST，建议 hosts 枚举 4 台数据面 + 固定 `rest.bind-port`（stream/adhoc 用不同端口），AM 漂移自动跟随。

---

## 附录 A：验证命令与结果

```bash
# 登录取 token（响应头 dinky-token）
curl -X POST http://localhost:8888/api/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"dinky123!@#","ldapLogin":false,"autoLogin":true}'
# → 200, dinky-token: 8e1bcc9e-02fc-4508-87dd-0fbdaddc905d, Set-Cookie Max-Age=36000

TOKEN="8e1bcc9e-02fc-4508-87dd-0fbdaddc905d"

# 无凭证 → 401
curl http://localhost:8888/openapi/version
# → 401 code:7 未能读取到有效 Token

# 纯 header（无 cookie）→ 200
curl -H "dinky-token: $TOKEN" http://localhost:8888/openapi/version
# → 200 1.3.0-SNAPSHOT

# 纯 cookie → 200
curl -H "Cookie: dinky-token=$TOKEN" http://localhost:8888/openapi/version
# → 200

# 无效 token → 401
curl -H "dinky-token: invalid" http://localhost:8888/openapi/version
# → 401 Invalid Token

# DS 回调正向（header token，不存在 ID 验证鉴权边界）→ 200 业务错
curl -X POST http://localhost:8888/openapi/submitTask \
  -H "Content-Type: application/json" -H "dinky-token: $TOKEN" -d '{"id":99999}'
# → 200 code:1 Task Not Exist （鉴权通过）

# DS 回调负向（无 token）→ 401
curl -X POST http://localhost:8888/openapi/submitTask \
  -H "Content-Type: application/json" -d '{"id":99999}'
# → 401 code:7 Can Not Read Token
```

## 附录 B：关键代码位置索引

| 主题 | 文件 |
|---|---|
| Sa-Token 配置 | `dinky-admin/src/main/java/org/dinky/configure/SaTokenConfigure.java` |
| 路由守卫/白名单 | `dinky-admin/src/main/java/org/dinky/configure/AppConfig.java:77-113` |
| sa-token 参数 | `dinky-admin/src/main/resources/application.yml:126-149` |
| openapi 鉴权/回调 | `dinky-admin/src/main/java/org/dinky/controller/APIController.java:69,81-92` |
| 登录链路 | `dinky-admin/src/main/java/org/dinky/service/impl/UserServiceImpl.java:183` |
| 鉴权扩展点 | `dinky-admin/src/main/java/org/dinky/security/PermissionService.java:41` |
| API Token（未完整） | `dinky-admin/src/main/java/org/dinky/controller/TokenController.java:131`、`service/impl/TokenServiceImpl.java` |
| DS 推送核心 | `dinky-admin/src/main/java/org/dinky/service/impl/SchedulerServiceImpl.java:68,80` |
| DS REST 客户端 | `dinky-scheduler/src/main/java/org/dinky/scheduler/client/ProcessClient.java` |
| DS 配置项 | `dinky-common/src/main/java/org/dinky/data/enums/Status.java:381-388` |
| 前端 401/初始化 | `dinky-web/src/requestErrorConfig.ts`、`dinky-web/src/app.tsx:62` |
| 前端租户 cookie | `dinky-web/src/utils/function.tsx:119-124` |
| 集成文档 | `docs/docs/practical_guide/Integration_practice/dinky_integration_ds.md` |