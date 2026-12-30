# Dinky Qiankun 第一阶段验证记录

日期：2026-12-29。状态：前端源码开发及本地构建/模拟接口浏览器联调完成；未在线发布、未修改 Portal 菜单授权、未下线线上旧路径。

后续部署约定更新：静态入口由下文原 `/dinky-micro/` 改为 `/dinky/`，并调整为仅消费 SQL 配置的卡片/Logo 产品项；下文浏览器记录为调整前的第一阶段证据。最新目录配置与 SQL 见[目录部署手册](../deployment/dinky-nginx-directory-deployment.md)。新 `/dinky/` 是仍需保留的 Qiankun 静态路径，不再承载 iframe。

## 交付范围

Dinky 前端已使用 Umi 内置 Qiankun slave，默认 micro 构建；基座源码已同步到 `D:/workspaces/code/dataops/dataops-frontend/dlite-front-main`。卡片与 Logo 全局产品菜单进入 `/realtime`，由基座渲染左侧业务菜单，隐藏 Dinky 重复应用导航。静态资源路径 `/dinky-micro/`，API 保留 `/dinky-api/`。

Dinky 与基座的专用 iframe 桥接、postMessage 接线、安装脚本及桥接测试已退役；基座通用 iframe 功能保留。当前后端功能边界保持原样，第二阶段再处理 API Token 及业务长连接适配。

## 构建与静态检查

| 项目 | 结果与边界 |
| --- | --- |
| Dinky 生产 micro 构建 | 通过，Node 22.23.0、Umi 4.7.50、React 18；产物 `dinky-web/dist` |
| 基座生产构建 | 通过，沿用 Node 16.20.2、Webpack 4、React 16；产物为基座 `main` 目录 |
| 接入契约测试 | 9 项通过，覆盖路由边界、详情归属、宿主配置校验、上下文重放、卸载取消、初始化路径、权限菜单、入口授权失败关闭、未保存拦截、宿主就绪时序、CSS 作用域与 keyframes |
| 原请求路径回归 | 通过，真实 Axios adapter 验证同源 API 前缀、CSRF/租户头与 LOCAL 分支 |
| 原错误消息回归 | 通过，React 渲染 Error/异步/通知、回退及不序列化请求对象 |
| Kubernetes 模板 | `kubectl kustomize deploy/kubernetes/portal` 渲染成功；未 apply、未连接集群做运行验收 |
| Git 空白检查 | `git diff --check` 通过 |
| 全量 TypeScript | 未通过，343 条诊断；现有 umi/redux/uuid 声明、rc-dock 和其他页面类型问题仍存在。新接入文件 MicroShell/microApp/hostMenus 无诊断。生产构建通过不等于全量类型通过 |

本地构建日志在仓库根目录 `.qiankun-web-build.log`、`.qiankun-host-build.log`，类型诊断在 `.qiankun-tsc.log`。

## 浏览器联调

使用真实基座和 Dinky 生产包，配合 `tools/qiankun/serve-smoke.cjs` 提供的合成 Portal/Dinky 接口数据，仅监听 `127.0.0.1:18731`；没有连接真实数据库或 Flink。

已观察到以下行为：

- 首页“流平台”卡片进入基座工作台，Dinky 以子应用挂载；统一左侧菜单显示工作台、数据开发、运维中心、注册中心、认证中心、配置中心和看板。
- Logo 产品导航的全部产品中出现“流平台”，进入同一工作台。未恢复旧“数据集成→实时计算”iframe 入口。
- 左侧切换数据开发/运维中心，页面路由与面包屑同步。
- 直接访问及刷新 `/realtime/devops/job-detail?id=1`，保留详情路径和 id，详情展示合成作业信息，左侧归属运维中心。
- 开发资源树加载合成作业；打开真实 Monaco 编辑器，显示 `SELECT 1;`，编辑为 `SELECT 2;` 后标签出现未保存标记。切运维中心弹出基座确认，取消后保留编辑内容，确认后进入列表。
- 连续 20 次同页“返回门户→卡片进入”，每次正常卸载与重新挂载；每次 DOM 均只有 1 个 `dinky-root`、0 个 iframe，style 节点在 57–59 间波动，未持续累积，控制台未新增 error。该检查不等同于完整堆内存、监听器或真实 WS 泄漏检测。
- 将 Dinky 租户从 `smoke-tenant` 切至 `smoke-tenant-2`，页面不整页刷新，租户标签、菜单及开发工作区重建正常，控制台无新增 error。合成数据相同，不作为真实跨租户数据隔离的证据。

联调中修复了 Umi Provider 层级、内容区高度以及同页返回时容器尚未出现就被 Qiankun 激活的时序问题；这些问题不能只靠生产构建发现。

## 发布前仍需完成

按[接入手册](../deployment/dinky-qiankun-frontend-integration.md)配置现有 Portal 产品/菜单授权契约并发布两端静态包，真实验证 Cookie、角色菜单、SQL 保存/提交、上传下载、WS 日志、退出/撤权、网关故障、海豚业务深链及 LOCAL 回归。真实 WS 的持续连接和资源清理不以模拟 fixture 中关闭 WS 的结果替代。

新版本验收后，由使用方下线线上旧 iframe 路径和旧菜单。不要删除新应用仍使用的 `/dinky-api/`，也不要下线其他产品的 iframe 能力。
