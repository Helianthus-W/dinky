# PORTAL Flink SQL 终端发布与验收

PORTAL 终端使用独立端点 `/api/ws/portal/sql-gateway`，沿用基座 Cookie 身份验证、严格 Origin 校验和 Dinky 当前租户成员关系。旧 `/api/ws/sql-gateway/` 在 PORTAL 中仍被拒绝。当前支持 Embedded 客户端连接已登记的 standalone、yarn-session、kubernetes-session 集群；不开放客户端自填地址、SQL Gateway 远端模式或恢复任意已有 session。

## 授权和隔离

- 必须具备数据开发页面权限及 `dinky-menu-10001`（`datastudio:terminal`）操作权限。基座验证的实例管理员沿用已有管理员语义，仍必须属于选定的 Dinky 租户；本地角色、同名账号均不授予权限。
- 浏览器只传 `tenantId`、`clusterId`、终端尺寸。服务端根据显式租户条件查询启用的集群及变量，初始化 SQL 通过首条 `TERM_INIT` 消息传递，避免写入 URL。WebSocket 会话与账号、用户 ID、租户、集群固定绑定；每次连接生成全新会话，不支持拿旧 sessionId 接管连接。
- 历史文件独立存放于 `tmp/flink-sql-history/portal/{tenant}/{user}/{服务端会话}/history`，正常关闭后删除。进程异常退出可能留下本租户独立文件，应按现有临时目录维护策略定期清理，勿把该目录公开为静态资源。
- 单后端最多 32 条终端连接，同一账号最多 4 条；90 秒无心跳、30 分钟无键盘输入、10 秒未初始化时关闭。身份及权限按现有连接复核间隔检查，最多 15 秒一次，另受基座身份权限缓存最多 30 秒影响。异常时关闭连接，不回退本地认证。
- 切换租户、退出登录、子应用卸载会关闭浏览器连接；Dinky 租户切换/退出接口还会撤销本后端同一基座凭据的所有终端。跨副本撤销依赖定期身份复核。关闭会释放 CLI、流、线程任务以及专属 Embedded Gateway；正在执行的远端作业生命周期仍由 Flink 配置决定。

终端内 SQL 使用 Dinky 后端/Flink 集群的执行身份。应用层隔离不等同于数据库、Catalog 或共享集群底层数据隔离；数据访问边界继续由各数据源凭据与集群权限落实。终端权限应授予需要交互式执行 SQL 的用户。

## 发布

1. 在基座 AUTH 数据库执行 `tools/qiankun/dinky-portal-terminal.mysql.sql`，核对新增节点后手动提交。在基座角色授权中给需要的用户分配“数据开发 → Flink SQL 终端”，刷新基座权限缓存。该脚本不修改角色授权关系，不需要重新导入全部菜单。
2. 从仓库根目录按既有 Flink 1.20.2 配置打包后端，更新后端镜像及 Kubernetes Deployment。本次修改了 `dinky-admin` 和 `dinky-gateway`，不能只替换前端。
3. 发布 `dinky-web/dist/` 内容到 `/opt/datalite/nginx/html/web/dinky/`。本次无需重建基座前端。
4. 合并 `tools/qiankun/nginx-dinky.locations.conf` 中新增的精确 `/dinky-api/api/ws/portal/sql-gateway` location 到实际 Nginx server。上游改为已验证的 `10.200.8.141:30888`，沿用实际 Host、Origin 及可信转发协议配置，执行 `nginx -t` 后 reload。不要用通用 API location 代替，它清除了 Upgrade 请求头。Kubernetes 自带 Nginx 模板也已添加该端点。

构建示例（仓库根目录）：

```powershell
mvn package '-Pprod,flink-single-version,flink-1.20' '-Dflink.version=1.20.2' '-Ddinky.skip.frontend=true' '-DskipTests'
Set-Location dinky-web
npm run build
```

## 验收

- 管理员进入已加入的租户，可选择该租户启用的会话集群并执行只读 `SHOW CATALOGS;`；普通账号只有页面权限时无法进入终端，补齐终端操作授权后可进入。
- 手工指定其他租户集群、任意地址、旧 sessionId、本地 Token、重复初始化或异常消息被拒绝。
- 同时打开两个终端，其历史文件、会话和输出互不串用；关闭其中一个不影响另一个。
- 切换租户、退出、关闭终端标签或卸载子应用后连接及 CLI 释放；撤销基座授权、禁用集群或移除租户成员关系后，存量终端在复核期限内断开。
- 浏览器网络中应看到新端点 `101 Switching Protocols`，URL 不携带 Token、初始化 SQL 或用户自填会话 ID。旧端点在 PORTAL 中仍返回拒绝。

本地自动化覆盖生产握手、真实 WebSocket 传输与使用替身 CLI 的权限/会话生命周期；实际 Flink 集群执行需发布后按上述步骤联调验证。

本次本地验证：37 项后端生产源码测试、17 项前端契约测试通过；Dinky 前端生产构建、Java 格式检查和 Flink 1.20.2 配置的完整 52 模块打包通过。后端发布包为 `build/dinky-release-1.20-1.3.0-SNAPSHOT.tar.gz`，前端为 `dinky-web/dist/`。尚未推送 Harbor、更新服务器配置或执行基座授权 SQL。
