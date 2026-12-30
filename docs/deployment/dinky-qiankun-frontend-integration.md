# Dinky Qiankun 第一阶段交付与接入

> 菜单授权已进一步调整为基座统一管理。当前发布请同时参考[统一菜单授权手册](dinky-portal-unified-menu-authorization.md)；下文早期由子应用投影菜单的描述已被该方案替代，租户模型本轮不变。

本次只改前端及发布配置，复用当前 PORTAL 后端。生产发布入口为首页“流平台”卡片和 Logo 全局菜单的“流平台”；两处均进入 `/realtime`。详情深链接可继续访问。旧 iframe 接线和桥接脚本已删除，线上旧路径由使用方在新版本验收后下线。

## 构建与产物

在 `dinky-web` 使用 Node 22（至少满足现有 Node >=18 约束）和已锁定依赖运行 `npm run build`，产物为 `dinky-web/dist`；默认构建是 Qiankun 微应用，Umi 插件导出 bootstrap/mount/unmount，根节点为 `dinky-root`。无需手工增加第二套 React 渲染入口。

`npm run build:standalone` 保留给独立 LOCAL 开发回归，使用 hash 路由；不作为本次基座产品入口。修改部署前先恢复 micro 构建，避免误发 standalone 产物。

基座工程为 `D:/workspaces/code/dataops/dataops-frontend/dlite-front-main`，使用原 Node 16 工具链运行 `npm run build`，产物目录 `main`。本仓库 `tools/qiankun/host` 保留对应接入源码副本；`tools/qiankun/install-host.ps1` 校验旧文件哈希后同步源码，拒绝覆盖并发改动，不写菜单数据库、不发布线上。无需再运行已退役的 iframe 安装脚本。

## 同源路径

本次按实际目录部署统一使用 `/dinky/` 静态入口，物理目录 `/opt/datalite/nginx/html/web/dinky/`；完整 Nginx 片段和配套卡片 SQL 见[目录部署手册](dinky-nginx-directory-deployment.md)。旧 iframe 退役指旧菜单/桥接，复用后的 `/dinky/` 静态路径必须保留。

| 路径 | 应返回 |
| --- | --- |
| `/portal` | 基座首页 |
| `/realtime`、`/realtime/*` | 基座 index.html，之后由 Qiankun 挂载 Dinky |
| `/dinky/` | 子应用 index.html |
| `/dinky/*.js`、CSS、worker、图标 | 对应静态文件；不存在时返回 404 |
| `/dinky-api/*` | Dinky 后端，剥离 `/dinky-api` 前缀 |

不得把 `/realtime/*` 代理到 Dinky 静态入口。参考 `tools/portal-host/nginx.conf.example` 和 `deploy/kubernetes/portal` 最新模板；集群中的基座 SPA fallback 继续由基座负责。Cookie 的 Domain/Path/Secure 应继续覆盖 API 路径，API 与已适配 WebSocket 的同源代理保持不变。

## 基座权限配置

本次没有在线修改 Portal 授权数据。上线前使用现有菜单/产品管理配置以下契约，并对目标角色授权；未配置时两处“流平台”入口不会凭空出现。不要修改为“请求失败时默认授予”。

| 字段 | 值 |
| --- | --- |
| 产品/子系统作用域 | `dlite-realtime` |
| 顶部菜单 code | `dinky-realtime` |
| 名称 | 流平台 |
| router | `/realtime` |
| pageRefType | `3`，内部路由 |
| childrenNav | `true` |
| projectFlag | `false`，本期不按基座项目隔离 |
| subSystemCode | `dlite-realtime` |

`POST multiMenu/view/top` 在 `systemCode=dlite-realtime` 时，只应向已授权用户返回上述菜单。该结果决定卡片和 Logo 产品菜单是否显示；微应用注册本身不产生授权。应用内部菜单在 PORTAL 初始化后依据 Dinky 原有 current/menuList 裁剪，通过回调交给基座现有左侧菜单渲染。Dinky 原生租户、成员和角色仍需按现有方式开通。

基座 `config.json/config_dev.json` 已增加 apps 项：`name=dinky-realtime`，`entry=/dinky/`，`activeRule=/realtime`，`container=#app-container`，`productCode=dlite-realtime`，`topMenuCode=dinky-realtime`。海豚对应的产品与菜单归属也改为配置字段，保留海豚现有授权查询。

## 已实现的交互

- 基座左侧渲染业务菜单，保留其原样式、图标和折叠交互；Dinky 隐藏重复品牌头、应用菜单和页脚，编辑器资源树/工具栏保留。
- 首次单租户直入、多租户选择；切换 Dinky 租户先处理未保存提示，再取消旧请求并重建工作区。没有把首页项目 ID 当作 Dinky 租户。
- 主菜单、子应用内部导航及浏览器导航接入未保存保护，刷新/关闭继续使用 beforeunload；身份失效和退出统一交给基座。
- 支持详情直达、query 保留、刷新、前进后退；详情选中所属业务菜单，地址不被默认菜单覆盖。
- Dinky 静态 CSS 编译时作用域限定，弹层容器和 CSS-in-JS 容器限定到 Dinky 根节点；不与基座共享 React/Ant Design 实例。
- embedded 模式不读写原 `persist:root`，编辑状态在当前挂载内存中维护；退出/重挂载不会恢复其他账号的编辑状态。
- 卸载取消当前请求并关闭现有全局 WS、停止重连、清理宿主状态订阅和弹层。普通页面卸载不调用基座退出接口。

## 验证与发布顺序

1. 构建两端，部署静态入口和基座包，先不下线当前线上旧路径。
2. 完成上述 Portal 菜单配置并只向测试角色开放；验证 Cookie、bootstrap、current 和当前租户。
3. 从首页卡片及 Logo 菜单分别进入，核对统一导航、权限、深链接和查询参数；刷新任意详情仍返回基座后挂载子应用。
4. 验证实际 SQL 编辑/保存、任务提交、上传下载和已开放日志；重复进入退出，检查请求、编辑器和连接清理；测试账号/租户切换、未保存取消离开、401/403/上游故障。
5. 验收后删除旧 iframe 菜单和桥接；保留新微应用使用的 `/dinky/` 和 `/dinky-api/`。其他产品仍使用的通用 iframe 不删除。

仅前端迁移，不恢复 SQL Gateway/Print Table/实时指标等当前 PORTAL 禁用端点，也不恢复 API Token 分支；这些属于第二阶段。生产发布、菜单授权和真实环境业务验收与本地模拟数据联调分别记录。

自动测试：`fnm exec --using 22.23.0 node --test tools/qiankun/tests/contract.test.cjs`。本地浏览器联调：`fnm exec --using 22.23.0 node tools/qiankun/serve-smoke.cjs`，浏览 `http://127.0.0.1:18731/portal`；仅监听 loopback，使用真实构建产物与合成接口数据，不连接真实数据库或 Flink，不能作为真实身份/业务验收。
