# PORTAL P0 本地验证工具

这是隔离的可执行原型，不属于 Dinky 生产认证实现。不会启动 Dinky 主应用或连接业务数据库。

## 运行

在仓库根目录执行：

```powershell
./tools/portal-p0/run.ps1
./tools/portal-p0/scan-entrypoints.ps1
```

前置条件：Dinky 已有打包依赖位于 `dinky-admin/target/dinky-admin-1.3.0-SNAPSHOT/lib`，已有编译类位于 `dinky-admin/target/classes`。运行脚本支持通过 `-JdkHome`、`-SpringTestJar` 指定本地路径；默认路径对应本次环境。工具不自动下载依赖、不改 Maven 配置。

验证程序使用 JDK 11 的 HTTP/WebSocket 客户端；没有改变 Dinky Java 8 的生产代码或目标版本。服务端依赖仍为当前 Dinky 打包的 Sa-Token 1.37.0、Spring 5.3.31 和 Undertow 2.2.28.Final。

脚本重新编译当前源码的 `AppConfig`、`SaTokenConfigure`、`TokenService` 和 `TenantContextHolder`，放到独立输出目录优先加载，其余依赖读取已有构建产物。真实 Sa-Token 拦截器来自 `AppConfig`；未整体运行生产应用的所有拦截器或业务服务。

程序在 loopback 随机端口启动：

- 本地 Portal/Base HTTP 契约桩，只有明确的虚构用户与项目。
- Undertow Servlet + Spring MVC 测试 Controller。
- Undertow JSR-356 WebSocket 端点与真实握手客户端。

`TokenMapper` 使用动态代理返回空 Token 列表并记录调用，不连接数据库；原型实际使用 Dinky 自定义 `TokenService`，因此能检测其初始化与删除时的持久化副作用。

输出：`target/portal-p0/results.txt`、`source-hashes.txt`、`entrypoints.csv`。服务器和容器在验证结束时关闭。仓库中 `entrypoints.csv` 是本次扫描快照；扫描工具只收集注解候选，不替代路由合成、继承、匿名规则及权限审查。

本地桩没有实现生产完整字段验证、缓存续期、CSRF、连接持续撤销或真实项目策略；不能把本程序直接注册为生产认证过滤器。真实已登录 Portal/Base 联调按用户要求留待后续共同执行。

结论见 [P0 验证报告](../../docs/analysis/dinky-portal-p0-validation-report.md)。
