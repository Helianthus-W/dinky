# Dinky 接入 DataOps：登录认证与鉴权源码分析

后续开发设计见 [Dinky PORTAL 模式开发方案](dinky-portal-mode-development-plan.md)。该方案参考海豚 PORTAL 模式进一步收敛认证边界，开发时以其决策为准。

当前范围已更新为v0.3 MVP：Dinky作为基座能力，账号生命周期归基座；按稳定登录账号复用或自动创建本地业务用户，两侧不新增身份表或变更表结构。保留Dinky原生租户/成员/角色、复用基座已有iframe，Base项目与权限映射延后。下文保留原始可行性分析，实施范围以开发方案为准。

分析日期：2026-12-28。范围：本地 `D:/workspaces/code/dinky` 与 `D:/workspaces/code/dataops` 当前源码。Dinky 为 `1.3.0-SNAPSHOT`，HEAD 为 `19ff7c522`；分析包含当前工作区内容，并非线上部署版本审计。

## 1. 建议结论

**采用 Portal 作为唯一交互式登录身份源，Dinky 保留本地映射用户和原有业务鉴权，通过适配层连接两者。首期建议“Portal 校验 + Dinky 会话桥接 + 请求时持续校验 Portal”。**

选择依据：

- 基座当前使用自有的 Redis 登录态，浏览器 Cookie 为 `dlite_login_token`；不是已经可供 Dinky 直接接入的标准 OIDC 身份提供方。
- Dinky 使用 Sa-Token 1.37.0，存在自定义 `SaTokenDao`、本地用户缓存，以及大量 `StpUtil.getLoginIdAsInt()` 调用。仅替换登录页面、Cookie 名或 Redis 配置无法完成接入。
- 基座已经在 DolphinScheduler 中实现 Portal 认证适配，可参考远程身份校验、响应解析、服务发现、超时及短缓存策略。
- Dinky 前端、WebSocket、SQL Gateway 仍直接使用 Dinky Token，先保留其会话接口，可以缩小首期修改范围。
- “统一登录”与“统一权限管理”要分别落地：身份来自 Portal，Dinky 操作权限通过明确映射逐步由基座管理；租户和项目必须有服务端校验与隔离。

**登录桥接后的 Dinky Token 只能作为本地兼容凭证，不能成为绕过 Portal 状态校验的第二套独立登录凭证。**

## 2. Dinky 现有认证链路

### 2.1 登录、用户信息和退出

| 行为 | 源码入口 | 实际处理 |
| --- | --- | --- |
| 登录 | `AdminController.login`，`POST /api/login` | 接收 JSON `LoginDTO`，调用 `UserServiceImpl.loginUser` |
| 本地认证 | `UserServiceImpl.localLogin` | 按用户名查本地用户，比较输入密码的 MD5 与存储值 |
| LDAP 认证 | `UserServiceImpl.ldapLogin` | LDAP 认证后查找或建立本地用户关系；仍需要 Dinky 用户与租户 |
| 登录条件 | `loginUser` | 检查用户启用、至少绑定一个租户，调用 `StpUtil.login`，记录登录日志并写入 Token 记录 |
| 当前身份 | `GET /api/current` | 要求登录和 `tenantId` Cookie，刷新用户、角色、菜单与当前租户 |
| 选择租户 | `POST /api/chooseTenant` | 更新本地用户缓存中的 `currentTenant` 和线程租户上下文 |
| Token 信息 | `GET /api/tokenInfo` | 返回 Sa-Token 信息，前端保存供连接等使用 |
| 退出 | `DELETE /api/outLogin` | 按当前登录用户 ID 调用 `StpUtil.logout` |

关键代码：

- [AdminController.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/controller/AdminController.java:70)
- [UserServiceImpl.java：登录](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/service/impl/UserServiceImpl.java:183)
- [UserServiceImpl.java：租户选择](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/service/impl/UserServiceImpl.java:356)
- [UserServiceImpl.java：构建用户信息](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/service/impl/UserServiceImpl.java:551)

### 2.2 Token 机制：当前没有启用 JWT 登录

`SaTokenConfigure` 返回普通 `StpLogic`，JWT 实现被注释。虽然存在 `sa-token-jwt` 依赖和 JWT 配置字段，不能据此认定当前是 JWT 认证。

配置中 `token-name=dinky-token`，读取请求头与 Cookie；`timeout=36000` 秒，`active-timeout=-1`，`is-concurrent=false`，`is-share=true`，`token-style=uuid`。`new StpLogic(...)` 的构造参数是登录类型，不能把传入的随机风格常量解释为已经改变 Token 生成算法。

更关键的是 `service.impl.TokenService implements SaTokenDao`：

- 运行时通过进程内 `dataMap/expireMap` 保存 Token 与会话状态。
- 初始化时读取 `dinky_sys_token`，经 `injectToken` 恢复 Token → 本地用户 ID，并填充一个简化的用户上下文。
- `UserInfoContextHolder` 是按本地用户 ID 索引的静态 `ConcurrentHashMap<Integer, UserDTO>`，并非按浏览器会话隔离。
- `upsertToken` 目前将登录 Token 记录的 `roleId/tenantId` 固定为 1，过期结束时间设为一天后；这与登录配置和真实租户选择并不完全一致。

因此，接入时不能照搬 `upsertToken` 作为统一认证持久化逻辑。重启恢复、真实租户、外部会话失效、有效期及多实例一致性必须一起处理。

关键代码：

- [SaTokenConfigure.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/configure/SaTokenConfigure.java:31)
- [TokenService.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/service/impl/TokenService.java)
- [UserInfoContextHolder.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/context/UserInfoContextHolder.java)
- [application.yml](D:/workspaces/code/dinky/dinky-admin/src/main/resources/application.yml:126)

## 3. Dinky 现有鉴权与隔离

### 3.1 接口、菜单和操作权限

`AppConfig` 注册 Sa-Token 拦截器，覆盖 `/api/**` 与 `/openapi/**`，对登录和部分初始化接口排除拦截；`/openapi/**` 另有显式登录检查。`/api/**` 的实际保护还依赖 Controller 上的 `@SaCheckLogin`、`@SaCheckPermission` 等注解，不能仅凭 URL 匹配就认定全部接口具备相同的操作权限校验。

`PermissionService implements StpInterface` 提供权限码和角色码。主要关系为：

```text
dinky_user → dinky_user_role → dinky_role
                               ↓
                       dinky_sys_role_menu → dinky_sys_menu.perms
```

本地用户 ID 1 在 `PermissionService` 中直接获得全部权限。前端又使用 `superAdminFlag` 决定管理员菜单与按钮显示；接入时要同时处理后端特判与前端标志，不能把基座用户 ID 原样当作 Dinky ID，也不能简单把“管理员”统一映射成本地 ID 1。

`TaskOperationPermissionAspect` 对 `@CheckTaskOwner` 增加任务负责人检查，受任务锁定策略影响；另有行级权限构建逻辑。登录成功或菜单可见，不代表可以执行全部任务操作。

前端 `app.tsx` 通过 `/api/current` 初始化用户与菜单，`access.ts` 控制路由，`hooks/useAccess.tsx` 控制按钮。直接把 Qiankun 的用户对象写入前端，无法满足这些后端检查。

关键代码：

- [AppConfig.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/configure/AppConfig.java:74)
- [PermissionService.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/security/PermissionService.java:55)
- [RoleMapper.xml](D:/workspaces/code/dinky/dinky-admin/src/main/resources/mapper/RoleMapper.xml:95)
- [MenuMapper.xml](D:/workspaces/code/dinky/dinky-admin/src/main/resources/mapper/MenuMapper.xml:99)
- [TaskOperationPermissionAspect.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/aop/TaskOperationPermissionAspect.java:60)
- [前端 app.tsx](D:/workspaces/code/dinky/dinky-web/src/app.tsx:65)

### 3.2 租户隔离与连接认证

`TenantInterceptor` 从 Cookie 读取 `tenantId`，查询缓存用户的租户列表并设置 `TenantContextHolder`。MyBatis Plus 的 `TenantLineInnerInterceptor` 再给指定业务表加入租户条件，覆盖任务、目录、集群、数据源、角色、历史等。

这里有几个与接入直接相关的事实：

- `TenantInterceptor` 未在自身实现请求结束后的上下文清理；本次全局检索中，`TenantContextHolder.clear()` 的调用出现在作业线程中，未发现普通 HTTP 请求统一清理。
- `chooseTenant` 服务方法只检查租户存在，方法内部未验证当前用户是否属于目标租户。Cookie 拦截路径存在成员校验，但不能代替入口参数自身的检查。
- 未收到 `tenantId` Cookie 时，拦截器不会在该分支建立新的租户上下文。接入时应明确拒绝缺失上下文的业务访问，并在 `finally` 清理。
- `currentTenant` 被存在按用户 ID 索引的缓存中，同一用户多窗口不同项目的上下文可能互相覆盖。
- Dinky 的 `dinky_git_project` 是 Git 项目实体，不等于基座的业务项目空间。

连接入口还包括：

- 全局 WebSocket：`/api/ws/global/{token}`，`onOpen` 通过 `StpUtil.getLoginIdByToken` 校验。
- SQL Gateway：`SqlGatewayHandshake` 从查询参数、请求头、Cookie 提取 Token，校验 Sa-Token 登录态。
- SSE、下载接口和 Flink 代理也需纳入接入验收，不能只覆盖普通 REST 接口。

关键代码：[TenantInterceptor.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/interceptor/TenantInterceptor.java)、[MybatisPlusConfig.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/configure/MybatisPlusConfig.java:100)、[GlobalWebSocket.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/ws/GlobalWebSocket.java:80)、[SqlGatewayHandshake.java](D:/workspaces/code/dinky/dinky-admin/src/main/java/org/dinky/ws/SqlGatewayHandshake.java)。

## 4. DataOps 基座现有链路

### 4.1 主登录与请求认证

```text
dlite-front-main 登录页
  → POST /dlite-portal/sign/login（表单，含验证码）
  → LoginServiceImpl.checkLogin
  → 密码验证与用户/租户查询
  → 写 dlite_login_token Cookie
  → Redis 保存 Token → PortalUser JSON

业务请求
  → MyRequestFilter → common-user RequestFilter
  → 校验 Cookie Token / 处理 access_token 分支
  → AccessUtil.getRemoteUser → PortalUserUtils 读取 Redis
  → request 属性 + PortalThreadLocal
  → Controller / Service
  → finally 清理 PortalThreadLocal
```

`LoginServiceImpl` 先对传入密码执行现有传输格式解密，再委托 `validatePassword` 校验；这与 Dinky 的本地密码格式不同。统一登录不需要同步或转换两边密码。

`UserConstants` 中默认登录态有效期为 1800 秒，实际值可配置。`OauthInfoServiceImpl.checkToken` 会在成功时刷新 Redis TTL，属于滑动续期；`checkAccessToken` 则主要检查键是否存在。浏览器 Cookie 与开放接口 access_token 虽然都落 Redis，但不能因此视为同一种凭证语义。

`PortalUser` 含 Long 类型用户 ID、用户名称、类型、状态、租户 ID/编码等；用户类型为 0 超级管理员、1 管理员、2 租户管理员、3 普通用户。

关键代码：

- [LoginController.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/web/login/controller/LoginController.java:69)
- [LoginServiceImpl.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/web/login/service/impl/LoginServiceImpl.java:67)
- [RequestFilter.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/common-user/src/main/java/com/dlite/portal/oauth/filter/RequestFilter.java)
- [AccessUtil.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/common-user/src/main/java/com/dlite/portal/util/AccessUtil.java:254)
- [PortalUserUtils.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/common-user/src/main/java/com/dlite/portal/util/PortalUserUtils.java:29)
- [OauthInfoServiceImpl.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/web/user/service/impl/OauthInfoServiceImpl.java:72)

### 4.2 可复用的接口和已有接入实现

| 接口/实现 | 能力 | 接入注意事项 |
| --- | --- | --- |
| `POST /dlite-portal/oauth/token/getUser` | 获取当前已认证的 PortalUser | 服务端转发所需 Cookie，并设置 `Accept: application/json`；校验业务 code 和 data，不能只判断 HTTP 200 |
| `POST /dlite-portal/oauth/token/check` | 检查 Token 并续期 | 只返回布尔值，不能单独承担用户和租户解析 |
| `POST /dlite-portal/oauth/token/remove` | 删除登录态 | 可用于退出集成，需与本地桥接会话、连接及缓存联动 |
| `auth` / `multiMenu` | 用户、角色功能授权，菜单与权限码映射 | 不等于已经存在一个可直接返回 Dinky 所需正向权限集合的接口 |
| `dlite-base /project/list` | 根据用户类型和归属过滤项目 | 适配层必须由已验证用户确定查询身份，不能转发浏览器任意指定的用户名 |
| DolphinScheduler `PortalAuthenticator` | 请求时远程校验 Portal，短缓存，创建本地用户 | 可复用设计；它没有 Dinky 的 Sa-Token、租户 Cookie 和 WebSocket 兼容约束 |

DolphinScheduler 当前实现实际由 Cookie 解析身份，默认缓存 30 秒，校验用户 ID、名称、类型、状态及普通用户的租户信息，并创建本地普通映射用户。类注释提到的可信服务请求头不应直接视为当前方法已实现的能力；复制代码前应以执行路径为准。其按用户名绑定用户的做法也建议在 Dinky 新接入中升级为稳定 ID 映射。

基座保留 CAS 相关依赖和过滤器配置源码，但 `SsoFilterConfig` 中 CAS Bean 被注释；不能按“现成 CAS Server”规划。现有 `OauthController` 提供自有生成、刷新、检查等接口，本次未发现这些入口构成完整标准 OIDC Provider 的证据。

关键代码：[OauthController.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/web/user/controller/OauthController.java:114)、[PortalAuthenticator.java](D:/workspaces/code/dataops/dolphinscheduler/dolphinscheduler-api/src/main/java/org/apache/dolphinscheduler/api/security/impl/portal/PortalAuthenticator.java:110)、[SsoFilterConfig.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/config/SsoFilterConfig.java)、[ProjectServiceImpl.java](D:/workspaces/code/dataops/dataops-backend/dlite-base/dlite-base-web/src/main/java/com/dlite/base/web/project/service/impl/ProjectServiceImpl.java:180)。

### 4.3 基座权限与前端上下文

Portal 的 `AuthServiceImpl` 汇总用户直接功能授权、角色功能授权和菜单父节点。基座前端读取 `multiMenu`、权限编码映射，并通过 Qiankun 传递用户、项目等状态。

需要特别注意 `/auth/getProjectFunctionAuth` 的注释明确表示返回“没有权限”的 `nav/btns`。不能把它直接当作 Dinky 的允许权限集合。多产品权限还涉及 `systemCode` 与认证数据源路由，新增 Dinky 权限命名空间时需要一起验证。

当前检视的 `common-user RequestFilter` 负责认证和身份上下文，没有逐接口消费 Dinky 权限码的逻辑。因此，接入它并不自动完成 Dinky 的接口授权。

关键代码：[AuthServiceImpl.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/web/auth/service/impl/AuthServiceImpl.java:84)、[AuthController.java](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/web/auth/controller/AuthController.java:252)、[主应用 global.js](D:/workspaces/code/dataops/dataops-frontend/dlite-front-main/src/service/global.js:67)、[主应用 index.jsx](D:/workspaces/code/dataops/dataops-frontend/dlite-front-main/src/pages/main/index.jsx:45)。

## 5. 可行方案比较

| 方案 | 可行性与改造量 | 结论 |
| --- | --- | --- |
| 同步账号密码，两边各自登录 | 不能解决单点退出；密码格式、状态、权限会分叉 | 不采用 |
| 只共享 Cookie 名、Redis 或 JWT 配置 | 两边 Token 数据结构、认证逻辑及上下文不同 | 不能作为完整方案 |
| 接入 `common-user`，直接替换 Dinky 全部认证 | 可做，但要改大量 StpUtil、缓存、WebSocket 与 Token 管理 | 首期不建议直接整体替换 |
| Portal 校验 + Dinky 会话桥接 + 持续校验 | 登录和连接机制兼容度高；需要外部会话绑定、租户/权限映射 | **首期推荐** |
| Portal 每请求认证 + Dinky 请求级 Sa-Token 身份适配 | 身份源更单一；需设计并验证请求级 StpLogic 适配，连接路径也要调整 | 可作为后续收敛方向 |
| 短期一次性票据兑换 | 跨域或无法共享 Cookie 时可行；Portal 需要新增票据签发和原子消费能力 | 跨域备选；兑换后仍要解决失效同步 |
| 标准 OIDC/OAuth2 授权码接入 | 长期可行，但需要真正的身份服务与客户端改造 | 适合后续平台统一 IAM 建设 |

## 6. 首期推荐设计

### 6.1 请求流程

```mermaid
sequenceDiagram
    participant B as 浏览器/基座主应用
    participant D as Dinky 认证适配层
    participant P as Portal
    participant A as 基座项目/权限服务
    participant S as Dinky Sa-Token与业务接口
    B->>P: 现有登录
    P-->>B: 基座登录 Cookie
    B->>D: 进入 Dinky，携带 Cookie 和目标项目
    D->>P: POST token/getUser，验证外部身份
    P-->>D: 有效用户与租户
    D->>A: 校验项目归属、访问资格及功能授权
    D->>D: 查找/创建映射用户与空间关系
    D->>S: 建立本地会话，构建用户和租户上下文
    S-->>B: Dinky 兼容 Token 和当前用户信息
    B->>D: 后续 REST 或连接请求
    D->>P: 校验 Portal 会话（允许有界短缓存）
    D->>S: 外部身份、会话绑定、空间均通过后执行
    S-->>B: 原有业务结果
```

建议首期同源反向代理：例如基座页面 `/`、Dinky 页面 `/dinky/`、Dinky API `/dinky-api/`；这些是建议的新路径，需要配置转发重写，不能视为仓库已具备。代理需覆盖 REST、WebSocket、SSE、下载及资源路径。

新增启动/会话桥接端点可采用 `POST /api/auth/portal/session`（建议接口，尚未实现）。其职责依次是验证 Portal、验证 Dinky 使用资格和项目、解析映射、初始化本地会话、返回兼容 UserDTO。前端后续继续使用 `/api/current`、`/api/tokenInfo` 等约定。

后续请求的适配过滤器必须先于现有 Sa-Token 及租户拦截器；校验 Portal 身份与 Dinky 本地 Token 的绑定关系，防止两个有效凭证属于不同用户、不同会话或不同空间。PORTAL 模式下，现有本地与 LDAP 登录入口应关闭或限定独立运维入口。

### 6.2 三组映射

以下表名是建议新增设计，尚不存在于当前源码。

| 映射 | 建议唯一键 | 用途 |
| --- | --- | --- |
| `external_user_mapping` | `(identity_source, portal_user_id)` | 映射到独立分配的 `dinky_user_id`；用户名仅作为可更新属性 |
| `external_space_mapping` | `(identity_source, portal_tenant_id, portal_project_id)` | 映射到 Dinky 租户或未来独立的项目空间 |
| `external_session_binding` | 外部会话标识 + 本地会话标识 | 约束 Token 所属身份、有效期、空间与撤销状态 |

保留本地用户，是因为任务负责人、创建更新人、审批、登录日志及角色关联都依赖 Dinky 用户 ID。自动创建必须使用唯一约束和事务处理并发首次访问；禁止按同名自动接管既有账号，尤其是管理员账号。

### 6.3 租户与项目如何对应

建议首期采用 **“一个基座租户下的一个项目，对应一个 Dinky 租户”**，利用现有任务、集群、数据源等表的 `tenant_id` 隔离。映射键保留基座租户与项目 ID，不直接复用其 Long ID 为 Dinky Integer ID。

它的代价是同一基座租户的多个项目在 Dinky 中相互隔离，集群和数据源等共享能力需要额外规划；并且 Dinky 并非全部表都受租户插件保护，不能宣称完成此映射就已经覆盖所有资源。

如果产品明确要求多个基座项目共享 Dinky 租户，应新增真正的项目维度，覆盖任务、目录、集群引用、权限、历史及查询，改造范围明显更大。仅用目录区分项目不足以承担数据隔离。

无论选哪种方式，浏览器传入的 `projectId/projectCode/tenantId` 都只能作为选择意图。后端必须按已验证身份验证项目成员关系和映射，再建立当前请求上下文。上下文应按请求/会话保存，避免按用户共享的 `currentTenant` 覆盖多窗口状态。

### 6.4 权限统一分两步

1. 首期由基座控制 Dinky 产品入口、项目资格和预定义角色映射；Dinky 继续执行现有菜单权限、接口注解、负责人及数据隔离。此时是统一身份和访问资格，功能授权仍是过渡模式。
2. 后续把 Dinky 功能点纳入 Portal 授权目录，建立 `Portal 功能码 → Dinky PermissionConstants` 的显式映射；后端 `PermissionService` 与前端菜单读取同一份有效权限快照。收回权限时同步失效缓存和会话权限版本。

有效权限应同时受基座许可、当前项目范围与 Dinky 业务约束限制。禁止把两个权限集合简单取并集；基座管理员也不应默认变成 Dinky 全局超级管理员。

### 6.5 退出、禁用、续期与多实例

- 不能只在首次进入时验证 Portal，然后允许 Dinky Token 独立存活 10 小时。
- 校验结果可以短缓存，例如 15～30 秒，必须明确这也是撤销传播的最大窗口之一；严格即时收回需要主动失效通知或每次验证。
- 缓存只允许在自身有效期内使用；缓存过期后 Portal 不可用应拒绝访问，并区分身份无效与上游不可用。无有效缓存不能因超时回退为本地会话放行。
- 本地会话不得超出外部会话有效边界。当前 `getUser` 没有明确返回剩余 TTL 的契约，若需精确同步，应扩展认证查询响应，不能猜测默认过期时间。
- 基座退出后，下一次外部校验应撤销对应 Dinky 会话；Dinky 主动退出明确采用“退出整个基座”还是“仅离开当前产品”的产品语义。
- 当前 `getUser` 主要读取 Redis 用户快照。要保证用户禁用立即或有界生效，Portal 应在禁用、删除、密码重置和权限收回时撤销/刷新关联 Token 或增加状态版本检查。仅检查快照中的 `status` 不保证它是数据库最新状态。
- WebSocket 不只在握手验证；还需要定期检查外部会话或主动关闭已撤销会话的连接。SSE、SQL Gateway 同样纳入。
- 多实例需共享桥接会话、撤销信息与用户上下文，或实现可重建的请求上下文。单纯添加 Redis 依赖不会替换当前自定义 `TokenService`，粘性会话也不能解决撤销同步。

## 7. 接入前需要处理的源码问题

这些是与本次统一认证直接相关的静态代码发现；是否在线上暴露，还需核对运行配置和网关。

| 发现 | 源码依据及影响 | 建议 |
| --- | --- | --- |
| 基座 `loginSSO` 缺失参数时填充固定账号及密码值，并直接走登录 | `LoginController.loginSSO`；`/sign` 又在请求过滤器排除配置中 | 接入环境关闭或重构为真正的外部身份校验；不得作为免登入口 |
| 基座过滤器有内部 URL 放行、子串匹配白名单和可配置排除路径 | `RequestFilter`、`MyRequestFilter`、`application.properties` | 新增认证端点使用精确匹配和明确服务认证；不要直接复制全部放行规则 |
| 当前认证日志包含 Token 或完整用户 JSON | Portal 登录、Token 检查及 `PortalUserUtils` | 新接入链路做日志脱敏，并清理相关原有日志 |
| Dinky 租户上下文及切换依赖 Cookie 和按用户缓存 | `TenantInterceptor`、`chooseTenant` | 服务端成员校验、拒绝缺失上下文、请求结束清理，支持多窗口空间隔离 |
| 登录 Token 持久化含固定租户/角色，重启可注入 Token | `upsertToken`、`TokenService.init/injectToken` | 桥接会话单独记录外部绑定；重启后必须重新确认外部有效性 |
| 前后端超级管理员判定来源不同 | 后端 ID 1、前端 `superAdminFlag` | 明确统一策略，默认最小权限，保留独立审计 |

## 8. 建议实施批次与验收

**批次一：认证和空间接入。** 新增可切换 `LOCAL/PORTAL` 模式、Portal 校验客户端、用户/空间映射、会话绑定、前端免登初始化、失效跳转和同源代理；修复租户上下文校验与清理。验收时应包含 REST、全局 WebSocket、SQL Gateway、SSE、下载、Flink 代理及已有应用 Token 的边界。

**批次二：授权管理归一。** 在 Portal 注册 Dinky 产品与权限，建立功能码映射、项目角色策略与菜单适配，处理权限变更传播。不要以批次一的登录成功代替本批次。

**批次三：运行保障与跨域扩展。** 共享会话存储、主动撤销、连接失效、多实例一致性；需要跨域时再增加一次性票据或标准身份协议。

最小验收用例：

- 基座登录后进入 Dinky 不再输入账号密码，直接打开 Dinky 深链接也能完成认证初始化。
- 无基座会话、失效会话、仅有残留 Dinky Token、两边用户不一致均不能执行受保护操作。
- 普通用户只访问有资格的项目；修改 Cookie、参数、资源 ID 或切换多窗口不能跨项目读写。
- 有查看权限而无编辑权限时，按钮和直接接口请求表现一致；负责人约束仍然生效。
- 基座退出、禁用、移出租户/项目、收回权限后，在约定时间内使 REST 和既有连接失效。
- 重启和双实例访问不恢复已撤销的外部身份，不串租户；首次并发访问只建立一条用户映射。
- Portal 不可用时区分 503 与未认证，且不允许过期缓存放行；JSON 业务失败、空用户均拒绝。
- 自动化任务使用单独的服务凭证和资源范围，不复用某个人的浏览器登录 Token。

## 9. 本次工作边界

已完成源码与配置静态扫描、主要调用链核对、现有 DolphinScheduler 接入实现对照和方案设计。未启动应用、连接 Redis/数据库、调用实际认证接口或进行联调，因此上述“可行”是源码层面的可落地判断，不代表已通过运行验证。

本次只新增分析文档；未修改两个应用的登录、权限代码，也未改动工作区已有的 `dinky-admin/src/main/resources/application-postgresql.yml` 修改。
