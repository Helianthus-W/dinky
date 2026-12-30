# Dinky PORTAL 模式 P0 验证报告

验证日期：2026-12-29（本机执行日志）。对象：当前工作区源码与本地已打包依赖。状态：**本地技术原型通过；真实登录态正向联调待执行。**

范围更新：v0.3明确Dinky作为基座能力，按基座稳定登录账号自动维护本地业务用户，两侧不新增身份表；保留Dinky原生租户/角色、复用基座iframe，不对接Base项目。本报告保留实验事实，Base正向联调和空间映射不再是本期P0关闭或发布条件，见[开发方案v0.3](dinky-portal-mode-development-plan.md)。P0没有覆盖按账号自动创建、并发防重或历史账号整理，这些仍须在后续阶段验证。

## 1. 结论

**可以保留 Dinky 现有 Sa-Token 业务调用和权限注解，同时将 Portal 作为唯一浏览器身份源。** 当前版本已有明确可用的服务端接口，不需要把 Dinky 登录 Token 返回浏览器，也不必为了 P1 改写全部 `StpUtil` 调用。

验证中真实执行了 `createLoginSession → setTokenValueToStorage → Dinky AppConfig 中注册的 SaInterceptor → 测试 Controller`，`isLogin()`、`getLoginIdAsInt()`、`@SaCheckLogin`、`@SaCheckPermission` 均正常工作。

WebSocket 也已通过真实 Undertow/JSR-356 握手验证：Cookie 验证完成后，可将每条连接的身份通过 Principal 传入 Session，无需 URL 登录 Token、共享 Configurator 用户字段或前端用户名断言。

本地最终 **25 项检查通过**，其中包括 32 个并发 HTTP 请求、12 个并发 WebSocket 握手。检查输出见 [原始检查结果](dinky-portal-p0-check-results.txt)。

**建议保留 PORTAL 开发方向，但进入 P1 前应共同确认权限范围与项目映射；本报告不表示 Dinky 已完成集成，也不表示 P0 的真实正向联调已经完成。**

## 2. 实验环境和真实性边界

| 项目 | 本次使用 |
| --- | --- |
| 服务端 | 真实 Undertow 2.2.28.Final、Servlet、Spring MVC 5.3.31 |
| 认证框架 | 真实 Sa-Token 1.37.0，真实 Spring 请求上下文和注解拦截 |
| Dinky 源码 | 重新编译当前 AppConfig、SaTokenConfigure、TokenService、TenantContextHolder |
| Token 存储 | Dinky 原有 TokenService；TokenMapper 动态代理，不连接数据库 |
| 用户与项目权限 | 本地虚构 Portal/Base HTTP 服务，不是真实用户或授权策略 |
| 并发客户端 | JDK 11 HttpClient/WebSocket 客户端 |
| 生产代码变更 | 无；仅新增 tools 原型和文档 |

原型只提取 AppConfig 中实际注册的 SaInterceptor；没有整体启动 Dinky Spring Boot 应用，没有执行生产 TenantInterceptor 和全量业务接口。项目上下文由原型过滤器显式建立和清理；权限集合来自当前请求项目的测试实现，不代表现有生产 PermissionService 已经完成项目过滤。

因此，此次证明的是选定兼容机制及容器连接认证可以落地，不能用来宣称整个现有应用已具备租户、资源隔离或生产安全性。

## 3. Sa-Token 验证发现

### 3.1 可采用的确定接口

```java
// 只能在 Portal 身份及项目校验通过后执行。
String internalToken = StpUtil.createLoginSession(
        localUserId, new SaLoginModel().setTimeout(internalTtlSeconds));
StpUtil.getStpLogic().setTokenValueToStorage(internalToken);
```

这段机制的含义是：第一步建立服务端状态，第二步绑定到当前请求的 Sa-Token Storage。`setTokenValueToStorage` 不执行 Cookie 或响应头写入。

PORTAL 配置同时关闭 `is-read-body/is-read-header/is-read-cookie/is-write-header`，禁止浏览器凭证作为备用输入。即使浏览器提交真实有效的内部 Token，只要没有有效 Portal Cookie，原型仍返回 401。

不使用 `StpUtil.login` 或通用 `setTokenValue` 实现桥接，因为它们可能根据配置写 Cookie/Header。项目、权限和用户 DTO 仍需请求级封装；此 API 本身不会替开发者完成这些工作。

### 3.2 必须改变同用户会话策略

原型采用 `is-concurrent=true, is-share=false`，同一用户两个外部会话、两个项目同时可用，项目权限不相互叠加。

反向验证沿用 Dinky LOCAL 当前配置 `is-concurrent=false, is-share=true`，连续创建第二个内部会话会使第一个会话失效。因此 **不能照搬现有配置用于 PORTAL 内部桥接**。

### 3.3 Token 信息仍可能主动泄露

正常测试响应没有内部 Token，也没有 Set-Cookie。但调用原始 `StpUtil.getTokenInfo().getTokenValue()` 并返回，会直接输出内部 Token，测试已确认这一行为。

因此关闭 Cookie/Header 写入仍不足够；`/api/tokenInfo`、UserDTO、日志与 Token 管理接口必须逐项封闭或脱敏。这项检查的 PASS 表示“成功验证了已知限制”，并非该生产问题已修复。

### 3.4 自定义 DAO 有两个实际副作用

1. `SaManager.setSaTokenDao` 会自动调用 DAO 的 `init()`；当前 Dinky `TokenService.init` 会查询持久化 Token 并注入内存。不能只约定业务代码“不主动调用 init”来阻止旧 Token 恢复。
2. `logoutByTokenValue` 最终删除存储键时，会进入当前 `TokenService.delete` 并调用业务 `TokenMapper.delete`。

两条都已通过真实 TokenService、记录型 Mapper 代理观测。P1 必须拆分运行时 DAO 与旧 Token 表读写生命周期，不能无条件复用当前 Bean。

## 4. HTTP、并发与清理结果

| 检查 | 结果 |
| --- | --- |
| 真实 MVC 拦截器和登录/权限注解 | 通过 |
| 客户端伪造请求头、参数、Cookie 中的 dinky-token | 不改变已验证 Portal 身份 |
| 无 Portal Cookie、已撤销 Cookie | 返回 401 |
| 身份有效但项目无权访问 | 返回 403 |
| 同一用户在项目 A 可编辑、项目 B 只读 | 后端注解允许/拒绝符合当前请求项目 |
| 32 个并发 HTTP 请求 | 用户及项目结果均匹配 |
| Controller 抛出异常后复用工作线程 | 未观测到旧 RequestContext、项目或租户残留 |
| 残留内部 Token 在外部撤销后继续使用 | 入口拒绝；内部状态存在也不能独立认证 |

实验未启用身份缓存；因此撤销检查是直接调用本地桩的结果，不能据此声称生产的 30 秒缓存窗口已验证。异步 Servlet、线程池业务任务及全部数据查询也不在此次覆盖范围。

## 5. WebSocket 验证及挂载点调整

第一版把认证身份放在 Undertow 最外层 Handler，再进入 Servlet 部署链时，身份没有保留到 JSR-356 Session；这一路径未通过。

调整为 **Servlet 部署的 `addInnerHandlerChainWrapper`** 后，在实际 Servlet 安全上下文建立之后、WebSocket Upgrade 之前验证 Cookie，并为当前 exchange 设置认证 Account/Principal，Session 能正确取得身份。

最终验证结果：

- 有效 Cookie 和授权项目可以握手并收到对应用户/项目身份。
- 无效 Cookie、无权项目、非允许 Origin 分别在 Upgrade 前被拒绝。
- 12 个并发握手的 Session Principal 全部对应正确用户/项目。
- 外部身份撤销后不能新建连接。

生产集成可通过 Dinky 已有 `UndertowDeploymentInfoCustomizer` 配置扩展挂载该 Handler。不得把本原型中的最外层做法或共享 Configurator 属性直接移植。

本次只验证握手及 Session 身份，不涉及原有 `GlobalWebSocket` 推送数据分发、SQL Gateway 客户端创建、活跃连接持续撤销、SSE 和代理。上述仍属于 P3 的必要实施和验收内容。

## 6. 真实 Portal/Base 探测结果

依据主前端开发配置发现现有测试入口，使用不携带账号、Cookie 的请求进行探测：

| 请求 | 实际响应 |
| --- | --- |
| `POST /dlite-portal/oauth/token/getUser` | HTTP 200，JSON 业务码 `401` |
| `GET /dlite-base/project-context/projects` | HTTP 200，JSON 业务码 `401` |

结论：入口网络连通，未登录请求被拒绝；认证客户端不能只看 HTTP 状态，也必须识别 JSON 业务码。

本机既有 Dinky 和海豚常用端口未运行对应服务。按用户选择，**真实已登录正向联调留待后续共同执行**，没有调用登录接口、使用固定默认账号、读取浏览器 Cookie 或访问业务数据库。

后续正向联调需核对：Portal 成功字段和实时状态语义、Base 项目详情/操作响应、普通用户与管理员的项目范围、退出及用户禁用传播、备用 Cookie 处理、项目接口真实部署版本。匿名探测不能证明这些能力已部署。

此外，真实上游 200＋业务码 401 的结果要求方案修订：只有明确认证失败才映射 401；未知业务错误和缺失用户的成功响应应保持协议/上游错误区分。

## 7. 入口扫描基线

扫描当前 Java 源码得到 **318 个映射注解候选**：50 个 RequestMapping、116 个 GetMapping、83 个 PostMapping、42 个 PutMapping、25 个 DeleteMapping、2 个 ServerEndpoint。

这不是 318 个实际接口的结论：包含类级前缀，尚未合成完整路由、展开多路径、解析继承或审查实际保护规则。作为 P1/P2 逐项分类的输入，不能作为“全部接口已验证”的证据。

两个现有 JSR-356 入口分别位于 GlobalWebSocket、SqlGateway。原始候选表见 [entrypoints.csv](../../tools/portal-p0/entrypoints.csv)。

## 8. 可复现产物与下一步

- [运行脚本](../../tools/portal-p0/run.ps1)：重新编译选定当前源码并执行真实网络测试。
- [原型源码](../../tools/portal-p0/PortalP0.java)：独立服务、虚构身份、HTTP/WS 断言和 Mapper 观测。
- [说明与环境前置条件](../../tools/portal-p0/README.md)。
- [扫描脚本](../../tools/portal-p0/scan-entrypoints.ps1)。
- 当前运行结果、源码 SHA256 清单位于 `target/portal-p0`；核心结果另存为本报告旁的文本文件。

下一步共同评审：服务端Storage注入、PORTAL独立会话策略和DAO生命周期拆分，结合当前MVP落实Dinky原生租户/角色及iframe接入。Portal真实正向契约仍待验证，Base映射移至后续阶段。此次未提前实施P1生产认证逻辑。
