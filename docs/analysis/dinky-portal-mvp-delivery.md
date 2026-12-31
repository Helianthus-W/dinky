# Dinky PORTAL MVP 实施及联调说明

> SQL 终端现已新增独立 PORTAL 端点、基座操作授权和会话资源隔离；当前发布步骤见 [SQL 终端说明](../deployment/dinky-portal-sql-terminal.md)。下文保留初版关闭旧终端的历史边界。

> 本文保留 PORTAL MVP 的历史实施证据。前端已迁移至 Qiankun，旧 iframe 桥接脚本已退役；现行前端以[Qiankun 接入手册](../deployment/dinky-qiankun-frontend-integration.md)为准，后端能力边界在第二阶段调整。

实施依据：[开发方案 v0.3](dinky-portal-mode-development-plan.md)。本次实现身份主链路、原生租户权限适配和基座 iframe 桥接；真实 Portal 登录态、数据库及浏览器端到端验收尚待联调。

## 1. 已实现行为

- 默认 LOCAL；显式选择 PORTAL 后，只接受基座 Cookie，服务端固定地址 POST 查询 Portal 身份。不接收浏览器提供的身份头或旧 Dinky Token。
- 使用 Portal `name`（登录账号）精确匹配本地 `username`；保留已有用户 ID、任务及授权，不存在则事务创建 PORTAL 类型业务记录，不设密码、不默认授予角色/租户。大小写歧义、重复、已删除或本地停用账号拒绝进入。
- 当前租户由每个页面会话选择，每次请求校验本地成员关系，角色和菜单限定当前租户；服务端内部 Sa-Token 兼容原有权限注解，不向页面返回 Dinky Token。
- PORTAL 关闭手工建号/改名/密码/删除/恢复、Token 管理及 LDAP 入口；保留 Dinky 成员、角色及本地启停管理。Portal 管理员身份不自动成为 Dinky 管理员。
- bootstrap 之外的业务请求统一校验会话 CSRF 头及 Origin（兼容原生 GET 变更接口）；响应清除用户密码和认证 Token。线程租户上下文在请求和连接任务结束时清理。
- 新全局 WebSocket 使用 Cookie、Origin 和租户鉴权；运行任务按租户过滤，进程日志的 REST 和推送均限定当前用户及租户，JVM 信息仅限本地管理员。周期复核身份和成员权限，退出主动关闭已有连接。
- iframe 消息只处理就绪、认证失效、退出、未保存状态，双端验证 origin/source；基座主页面已有接线。

没有新增表、字段、索引或数据库迁移脚本。自动维护用户、原生角色分配及基座菜单配置仍涉及原表数据写入。

## 2. 当前能力边界

本期继续使用 Dinky 原生租户、目录和任务，不接 Base 项目。尚未完成资源隔离的旧 SQL Gateway WebSocket、Print Table 推送、实时指标推送、Git 构建日志 SSE、Flink WebUI 代理、旧 OpenAPI 和 Token 入口在 PORTAL 关闭，前端提供提示。历史指标查询仍走原有 REST 能力。上述能力后续单独适配，不能把旧连接入口重新放行。

自动创建防重采用进程内账号锁及事务，MVP 仅部署一个认证实例。原表没有可靠账号唯一约束，开启多个实例前须另行实现跨实例防重。身份缓存固定最长 30 秒，连接每 15 秒安排复核，正常情况下撤销在缓存到期后的下一次复核生效（约 45 秒加上游调用耗时及调度延迟）；不承诺即时全局退出。

## 3. 启动与代理

1. 备份并核对本地用户、租户、角色和任务归属；一次性确认历史同名账号属于相应基座账号，处理重复/大小写差异。尤其核对本地 ID=1 管理员与基座账号归属，禁止未经核对直接启用。
2. 保留现有数据库连接配置，在已有数据库 profile 后附加 `portal`，例如 `--spring.profiles.active=postgresql,portal`。配置来自 [application-portal.yml](../../dinky-admin/src/main/resources/application-portal.yml)。当前原生 Flyway 配置使用完整 active profiles 拼接迁移目录，组合 profile 时还必须显式设置 `SPRING_FLYWAY_LOCATIONS=classpath:db/migration/postgresql`（MySQL 则用 mysql），并按数据库是否已完成初始化/升级决定是否启用迁移。
3. 设置 `DINKY_PORTAL_VALIDATE_URL=http://实际Portal内部地址/dlite-portal/oauth/token/getUser` 与 `DINKY_PORTAL_PUBLIC_ORIGIN=https://实际基座域名`（无尾斜线）。验证地址必须是固定 HTTP(S) URL；生产内部链路按实际网络启用 TLS/访问控制。
4. Dinky 前端构建目录 `dinky-web/dist` 发布到基座同域 `/dinky/`；REST 及连接经 `/dinky-api/` 转发，服务端收到原 `/api/` 路径。参考 [Nginx 示例](../../tools/portal-host/nginx.conf.example)。Dinky 后端仅向受控网关开放。
5. Portal Cookie 必须可发送到同域 `/dinky-api/`（核对 Domain/Path/Secure，推荐 Path=/）；不把 Cookie/Token 放在 iframe URL、localStorage 或消息中。
6. 在基座现有菜单管理创建“实时计算”：路由 `/realtime`、`pageRefType=2`、iframe 目标 `/dinky/#/`，按基座菜单权限分配。使用当前菜单编辑页对应的 URL 字段，不直接执行数据库 INSERT。本次未在线写入菜单或修改 Nginx。
7. 基座主页面 `src/pages/main/index.jsx` 和同目录 `dinkyIframeBridge.js` 已修改并构建通过。可复核 [桥接源码副本](../../tools/portal-host/dinkyIframeBridge.js)及[安装脚本](../../tools/portal-host/install.ps1)；已安装环境不要重复运行脚本。

用户首次进入会自动产生本地业务记录；未开通租户显示提示，由已核对的 Dinky 管理员通过原生成员/角色页面授权，再刷新进入。无独立 Dinky 注册或密码流程。

## 4. 验证与剩余验收

本地验证结果（[摘要](dinky-portal-mvp-validation.txt)）：

| 检查 | 结果 |
| --- | --- |
| Maven 后端 47 模块编译 | 通过；之后的 CSRF 收尾改动另经生产源码编译和下列测试验证 |
| 生产源码认证测试 | 17 项通过，含真实 Undertow 握手、租户越权拒绝、撤销关闭连接、Spring 条件装配、GET 操作 CSRF 及日志归属 |
| Dinky 前端生产构建 | 通过；含上传、子路径导航、PORTAL 初始化和连接适配 |
| 基座前端生产构建 | 通过 |
| iframe 桥接信任边界检查 | 通过；origin/source/path、退出目标、去重和监听清理 |
| 全量 TypeScript 检查 | 未通过，当前仓库仍有 344 条诊断，包含 umi/redux/uuid 声明缺失和其他页面类型问题；本次发现的用户按钮类型问题已修正，复核不再报该错误。生产构建通过不代表全量类型检查通过 |

本地生产源码测试见 `dinky-admin/src/test/java/org/dinky/security/portal/PortalAuthenticationTest.java`，可运行 `tools/portal-p0/run-production-tests.ps1`。脚本使用现有打包运行库、JDK 11 并以 Java 8 目标编译，无业务数据库依赖；映射器和事务管理器为测试替身，不能代替真实数据库并发/回滚验收。P0 25 项历史结果仍在 [P0 报告](dinky-portal-p0-validation-report.md)，与生产源码测试分别计数。

联调时至少核验：真实 Cookie 正向身份契约、已有/新账号、未开通与授权后刷新、多租户及双窗口、角色撤销、写入 CSRF、任务运行与日志隔离、iframe 刷新/全屏/下载/离开提示、基座与子页面退出、Portal 不可用、单实例并发建号及数据库事务回滚。LOCAL 本地/LDAP 使用真实数据的回归仍需执行。

回退先停止流量和连接，再取消 portal profile、恢复 LOCAL；保留本地业务用户及关系。自动创建的 PORTAL 用户无本地密码，LOCAL 登录会拒绝此类型；历史用户按上线前备份和原有策略恢复。无新增 DDL 需要回滚。

## 5. 部署与前端接入手册

- [Kubernetes 部署方案](../deployment/dinky-portal-kubernetes-deployment.md)：镜像、单副本模板、数据库/Secret/PVC、健康探针、Ingress、验收及回退。
- [基座前端接入手册](../deployment/dinky-portal-frontend-integration-manual.md)：同源代理、基座主前端发布、iframe 菜单、用户开通及浏览器排障。
- [PORTAL 专用 Kubernetes 模板](../../deploy/kubernetes/portal/README.md)：独立于现有 Helm，先部署内部服务，再按环境单独开放入口。
