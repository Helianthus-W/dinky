# Dinky 以 Qiankun 子应用接入 DataOps 基座方案 v0.3

日期：2026-12-29。状态：第一阶段已进入实施，现行代码与交付边界见[接入手册](../deployment/dinky-qiankun-frontend-integration.md)。

最新部署约定：静态入口使用 `/dinky/`，物理目录为 `/opt/datalite/nginx/html/web/dinky/`，复用该路径提供新的 Qiankun 产物。下文“下线旧 iframe 路径”仅指旧 iframe 接入配置/菜单，不删除新应用使用的 `/dinky/` 静态 location。首页卡片及 Logo 产品项均来自 Portal 数据库配置，不由前端自动补造。

最新范围：分两步交付。第一步完成前端 Qiankun 化、首页卡片、Logo 全局菜单入口、基座统一菜单及通用深链接，复用当前后端；第二步集中完成后端 PORTAL 功能适配及受控 API Token 分支。乾坤化完成并验收后移除 Dinky 专用 iframe 代码和配置，用户负责下线旧 iframe 路径，不再保留 iframe 回退通道。下文涉及后端能力恢复的内容作为第二步设计背景，不作为第一步实施任务。

依据：当前 Dinky 工作区、DataOps 基座前端源码及用户提供的首页截图。截图用于确定“流平台”卡片位置和入口诉求；本文以源码确认运行机制。用户已说明 iframe 已用于联调验证，历史文档中“待真实环境验收”的记录不覆盖这一最新说明；本文未重新执行线上验收。

## 1. 方案结论与目标体验

将 Dinky 改造成独立构建、独立发布的 Qiankun 子应用，通过基座首页“流平台”卡片和 Logo 全局菜单中的“流平台”入口进入。两处使用同一产品标识、授权及目标工作台，不创建两套菜单树或应用实例。基座承载统一门户、产品切换和顶栏；Dinky 在基座内容区提供实时开发、作业运维、注册中心及按权限开放的管理能力。

“卡片”是应用入口，点击后进入完整工作台，首页卡片本身不挂载 SQL 编辑器或长期实时连接。建议文案为“流平台”，描述为“实时 SQL 开发、作业发布与运行运维”。默认同页进入，保留返回门户入口；如果产品最终选择新页签，也应打开基座工作台地址。

首期采用以下边界：

- 复用现有 PORTAL Cookie 认证、业务用户维护、Dinky 原生租户和角色权限。
- 集成方式从 iframe 改为 Qiankun，不重做账号体系，不把基座用户对象直接当作后端认证依据。
- Dinky 应用级菜单纳入基座左侧导航，复用基座菜单组件与视觉规范；隐藏 Dinky 自带品牌顶栏、横向/侧向应用菜单、全局账号/退出和页脚。编辑器内部的资源树、图标工具栏、作业标签页属于业务工作区，继续保留。
- 基座项目与 Dinky 租户暂不映射，界面明确标注“Dinky 租户”。不自动把首页当前项目 ID 作为租户 ID。
- 验收切换前保留当前 iframe 联调环境；验收通过后清除 Dinky 专用 iframe 桥接和旧入口配置，由用户下线旧路径。最终只维护 Qiankun 接入，不交付 iframe 兼容模式。

```mermaid
flowchart LR
    A[基座门户：流平台卡片] --> B[基座工作台 /realtime/*]
    I[Logo 全局菜单：流平台] --> B
    B --> C[Qiankun 内容容器]
    C --> D[Dinky 子应用]
    D --> E[同源 /dinky-api/*]
    E --> F[Dinky 后端：PORTAL 认证与租户权限]
    F --> G[Portal 身份校验]
    F --> H[Flink 集群与原生业务数据]
```

## 2. 当前实现与差距

### 2.1 Dinky 已有基础

| 已确认事实 | 对本次接入的影响 |
| --- | --- |
| `dinky-web/package.json`：Umi Max `^4.4.4`、React `^18.3.1`、Ant Design `5.21.0` | 优先使用与当前 Umi 版本匹配的 Qiankun slave 集成；不照搬旧 React 子项目启动代码 |
| `config/config.ts`：hash 路由，生产 `publicPath: './'`，尚未配置 slave | 必须增加子应用构建配置、生命周期和资源路径适配 |
| `src/app.tsx`：PORTAL 初始化、动态路由、DVA 持久化、模块级 `extraRoutes/rendered` | 需确认初始化时序、重复挂载重置及缓存归属 |
| `utils/portal.ts`：按 `window.location.pathname` 是否以 `/dinky/` 开头决定 API 前缀 | 微前端中浏览器地址为基座路由，会失去此前的路径条件；必须改为显式运行配置 |
| iframe 使用 `postMessage` 处理 ready、认证失效、退出及未保存状态 | Qiankun 下 `window.parent === window`，原判断无法识别宿主，需要新增宿主适配层 |
| `global.less` 含 `html/body/#root`、`.header`、`.ant-layout`、`canvas` 等全局规则 | iframe 隔离消失后可能影响基座和其他子应用 |
| 全局 WebSocket 已有 Cookie 认证及 React effect 清理 | 可复用服务端入口，但要验证卸载期间关闭连接、停止重连和取消订阅 |

锁文件出现 Qiankun 的传递依赖，不代表当前已具备可加载的子应用入口；应以实际插件配置、导出的生命周期和构建产物验证为准。

### 2.2 基座已具备的接入链路

基座源码位置：`D:/workspaces/code/dataops/dataops-frontend/dlite-front-main`。

| 位置 | 当前行为 | 本次需要处理 |
| --- | --- | --- |
| `src/router.jsx` | BrowserRouter；`/portal` 是首页，其他业务路径进入 `pages/main` | `/realtime/*` 走基座主框架 |
| `src/pages/home/index.jsx` | 卡片来自 `queryHomeModuleList({systemCode:'portal'})`，默认 `window.open` | 配置“流平台”卡片，并为其确定同页跳转行为；不能只改卡片展示 |
| `static/main/config.json`、`config_dev.json` | `apps` 定义 entry/container/activeRule | 注册 Dinky，核对实际环境加载的配置文件 |
| `src/QiankunRegist.js` | 统一 `registerMicroApps`；以 pathname 前缀激活；props 当前只设置 publicPath/questUrl | 合并每个应用配置的 props，避免新增配置被覆盖；保持宿主只启动一次 |
| `src/pages/main/index.jsx` | 实际主页面；菜单类型 `3` 进入 Qiankun，`2` 为 iframe；已有全局状态 | 配产品/路由菜单、桥接状态、返回门户、离开保护和异常提示 |
| 同上 `setTopDefaultMenu/loadApp` | 海豚有保留深链的专用分支，其他未命中路径可能选默认菜单 | 给 Dinky 补齐有权限的前缀归属、详情深链恢复，保留 query；不能默认照用海豚特例 |

基座使用 React `^16.13.1`、Ant Design `4.3.3`、Webpack 4，Qiankun 声明为 `^2.0.24`。实施前应核实锁文件/部署实际 Qiankun 版本。两端 React、ReactDOM、Ant Design 独立打包，不通过 externals 共用运行时。

基座存在 `src/App.jsx`、`pages/main/index_route.jsx` 等相似历史文件。本次以 `router.jsx` 实际引用的 `pages/main/index.jsx` 为准。

## 3. 路由、入口与部署约定

### 3.1 建议路径

以下为拟定契约，实施前与网关路径核对，不代表已上线配置。

| 用途 | 建议路径 | 返回内容 |
| --- | --- | --- |
| 门户首页 | `/portal` | 基座首页 |
| 流平台入口 | `/realtime` | 基座工作台；初始化后进入有权限的默认业务页 |
| 实时开发 | `/realtime/datastudio` | 基座外壳与 Dinky 页面 |
| 作业运维 | `/realtime/devops/joblist` | 同上 |
| 作业详情 | `/realtime/devops/job-detail` 加原页面要求的 query | 同上；保留原业务参数契约 |
| 子应用 HTML/资源 | `/dinky/` | Qiankun 加载入口和静态文件 |
| 子应用 REST/连接 | `/dinky-api/` | 转发到 Dinky 原后端路径 |
| 待下线旧入口 | 现有 `/dinky/#/` | 迁移验收后由用户下线，不作为回退入口 |

基座业务路径、子应用静态路径、API 路径分离：刷新 `/realtime/...` 应返回基座 index；`/dinky/` 返回子应用 index；JS/CSS/worker 文件不存在时返回 404，不能以任一 SPA index 代替。

子应用建议用 browser 路由，基路径 `/realtime`；内部仍使用 `/datastudio`、`/devops/...` 等业务路径，通过 Umi 路由基路径统一处理。基座管理应用范围及门户导航，Dinky 管理范围内页面；不由双方同时强制重定向同一路径。Umi 编译 base、运行时 history 与宿主 basename 的具体组合由第一阶段验证后固定，避免重复拼接 `/realtime/realtime`。

`activeRule` 应精确匹配 `/realtime` 或 `/realtime/` 开头，避免误激活 `/realtime-other`。基座当前通用 `startsWith` 逻辑可为 Dinky 增加边界判断，不必同时改动所有旧应用。

### 3.2 基座应用注册示意

```json
{
  "name": "dinky-realtime",
  "entry": "/dinky/",
  "container": "#app-container",
  "activeRule": "/realtime",
  "props": {
    "contractVersion": 1,
    "routerBase": "/realtime",
    "assetBase": "/dinky/",
    "apiBase": "/dinky-api",
    "displayMode": "embedded"
  }
}
```

这是基座配置形态示意，须配合 `QiankunRegist.js` 合并 props 的代码调整。现有 `publicPath/questUrl` 为兼容字段，不能用 questUrl 代替 API 地址。静态地址须标准化为同源绝对 URL 或以 `/` 开头的明确路径。

### 3.3 三项独立配置

1. **首页卡片**：在门户首页模块配置中增加“流平台”，绑定可见权限，目标 `/realtime`。现有卡片跳转包含对完整 URL 的拆分逻辑，需为内部入口补充安全的同源解析或明确类型，不能只填相对 URL 后假设能正常进入。
   **Logo 全局菜单**：在 Logo 展开的全部产品/全局菜单中增加“流平台”，与首页卡片共用应用标识、访问权限和 `/realtime` 工作台入口；从其他产品切入时走统一离开确认与应用切换，不走 iframe URL。详情 URL 保留为可授权访问的业务深链接，不增加第三套产品入口。
2. **产品/菜单**：配置流平台产品及可访问路由，使用 `pageRefType=3`，纳入 `products`、顶部菜单、`allRoute` 等当前主框架使用的数据链路；原 iframe 的 `pageRefType=2` 不作为新主入口。实际 code/systemCode 按配置中心规范确定，不自行假定有新 systemCode。
3. **微应用注册**：配置 apps entry/activeRule/container 和运行参数。菜单存在不等于应用已注册，应用已注册也不授予菜单或后端业务权限。

从首页“流平台”卡片进入后，基座切换到流平台产品及其左侧业务菜单，不继续沿用“数据集成→结构化数据接入→实时计算”的临时 iframe 菜单归属。Dinky 原工作台、数据开发、运维中心、注册中心、认证中心、配置中心、看板等应用入口按现有路由与实际权限映射到基座菜单；不在内容区保留另一排深色横向导航。当前主框架的注册/加载链路较多依赖 `curSubMenu`，须提供有效菜单数据并验证挂载行为。

菜单统一要求：

- 使用基座现有菜单组件，统一宽度、浅色默认背景、字体、图标、行高、缩进、hover、选中、展开/折叠和滚动行为；跟随基座主题，不硬编码为永远浅色。
- 基座渲染应用菜单，Dinky 负责业务路由与页面权限；菜单可见范围取基座入口授权与当前 Dinky 有效权限的交集，复用现有 current/menuList 等接口，不新增后端权限模型。租户切换、撤权和重新挂载后刷新菜单，初始化时不闪现未授权项。
- 内部跳转、刷新、前进后退、详情深链均同步基座选中项、展开父项和面包屑；详情路由归属相应列表菜单，不要求每个详情地址都配置成菜单项。
- 复用有权限的应用配置实现通用深链接归属，替代海豚产品名硬编码；保留用户原路径和 query，回归海豚现有行为。
- Dinky 编辑器可保留独立明暗配色，其资源树、SQL 标签和功能图标不搬入基座应用菜单；基座导航颜色与编辑器主题分别控制。

## 4. Dinky 子应用改造

### 4.1 构建与生命周期

优先验证 Umi Max 4 对应的 Qiankun slave 插件。按实际安装版本补齐匹配依赖与配置，导出可识别的 `bootstrap/mount/unmount`；`update` 仅在选用的加载方式需要时使用。基座现有 registerMicroApps 模式下，动态上下文通过状态/回调传递，不假定更新配置就会自动调用 update。

不另起一套手写 React 根节点与 Umi 同时渲染。生命周期只由选定集成方案统一接管；根节点在 `props.container` 内定位，应用 bundle/global 标识唯一，并验证懒加载 chunk 不与其他应用冲突。

| 阶段 | 约定行为 |
| --- | --- |
| bootstrap | 一次性准备框架资源，不创建带用户/租户的长期连接 |
| mount | 接收并校验运行配置 → 订阅宿主上下文 → 初始化 PORTAL → 开通/租户门禁 → current 权限 → 渲染业务与连接 |
| context change | 主题/语言局部更新；身份或租户变化先离开确认，再取消旧请求、清理状态和连接、重新 bootstrap |
| unmount | 标记实例失效、停止重连、取消请求、释放资源、注销监听和回调，清理本次挂载的身份与路由状态 |

运行配置必须早于 `getInitialState` 的第一次网络调用生效。当前 `initializePortal` 注册的匿名 message 监听应改成可撤销订阅；`mode/csrf/bootstrap/navigating`、`extraRoutes/rendered` 等模块变量按挂载实例重置。用实例代次丢弃旧 bootstrap、current、任务详情等迟到响应，避免重挂载后恢复过期状态。

正式基座发布以 micro 构建为准。需要保留的 standalone profile 仅用于独立开发/LOCAL 回归，不作为本次生产 Dinky 的访问入口，不维护 iframe 专用构建。**运行容器类型与认证类型分开建模**：`embedded` 不代表已认证，`PORTAL` 也不意味着一定处于 iframe。

### 4.2 API、资源与连接

- 将 `apiUrl` 改为依赖受控 `apiBase`，REST、fetch、上传、下载、WebSocket 统一处理；不根据浏览器当前 pathname 猜测 Dinky 部署位置。
- 保留同源 Cookie、`X-Dinky-Tenant-Id`、`X-Dinky-CSRF`；首个 mode/bootstrap 请求也必须使用正确 API 前缀。
- 静态资源使用固定 `/dinky/` 或经验证的运行时 assetBase；覆盖 loading 脚本、图标、头像、字体、异步 chunk，避免相对 URL 落入 `/realtime/`。
- 单独验收 Monaco worker、编辑器语言资源、图表、终端等；不能只检查首页首屏。Worker 路径、CSP 与实际构建输出保持一致。
- WebSocket 使用同源 `wss://域名/dinky-api/api/ws/portal/global?tenantId=...`，Cookie 认证及服务端租户校验继续保留，不在 URL 传登录 Token。
- 微应用卸载仅停止前端连接、轮询及本次订阅，不停止已提交的 Flink 作业，也不执行基座全局退出。

### 4.3 布局、样式与缓存

1. embedded 模式隐藏 Dinky 品牌头、应用级横向/侧向导航、账号全局操作和页脚；应用菜单由基座统一渲染。保留有明确标签的本地租户选择和完整业务工作区，编辑器内部工具栏、资源树及标签页继续由 Dinky 管理。
2. 应用外层使用专属 class，例如 `.dinky-micro-app`，收敛全局 Less。尤其处理 `html/body/#root`、`.header/.content`、`.ant-*`、`canvas`、滚动条、全屏和 `100vh` 规则，工作区高度来自宿主可用区域。
3. Ant Design 5 配置独立 `prefixCls` 与弹层容器；Modal、message、notification 的静态调用也要适配，不能只设置普通组件的 ConfigProvider。CSS-in-JS 样式注入位置及卸载行为纳入检查。
4. Qiankun JS sandbox 保持启用；实验性样式隔离可作为补充。Shadow DOM 不是默认方案，先验证 Monaco、弹层和图表兼容性。沙箱不能代替 CSS、存储和后端权限隔离。
5. 当前 redux-persist 使用通用 `root`、localforage 默认库；需建立 Dinky 独立存储实例和键空间，业务编辑缓存再按用户/租户分区。上下文切换只清本产品对应状态，不使用 `localStorage.clear()`，也不删除其他应用的 `persist:root`。
6. 区分用户明确保存的草稿与临时状态；如迁移旧编辑缓存，使用一次性版本迁移，先识别账号/租户归属，无法识别时不自动复用。
7. 全屏作用于 Dinky 工作区，尺寸变化触发 Monaco/dock/chart 重新布局；清理 editor/model、terminal、worker、observer、定时器、事件、图表、对象 URL 和 keepalive 缓存。

## 5. 主子应用通信契约

新增一个宿主适配层，业务代码调用统一的 ready、dirty、认证失效、退出请求、离开检查接口。正式接入仅使用 Qiankun props 回调/状态订阅，移除 Dinky iframe postMessage 通道及 window.parent 分支，不新增 iframe 兼容适配。独立开发模式可使用受控页面导航。

### 5.1 配置、状态与事件

| 类别 | 拟定字段/接口 | 约束 |
| --- | --- | --- |
| 固定配置 | contractVersion、routerBase、assetBase、apiBase、displayMode | 挂载前可用，验证版本及同源路径，不接受任意外部跳转地址 |
| 展示上下文 | language、theme、user、project | user 仅展示，project 仅展示/上下文提示，不能直接授予权限或改租户 |
| 宿主导航 | navigateHost、goPortal | 白名单目的地；跨产品导航由基座协调 |
| 子→主 | onReady、onAuthRequired、onLogoutRequest、onDirtyChange、onError | 按实例标识处理、去重；回调不传 Cookie/Token、SQL 内容等敏感数据 |
| 主→子 | logout、主题/语言变更、上下文变更 | 应用只处理自己关心的状态；卸载后解除订阅 |
| 离开保护 | 注册 canLeave/离开检查，返回 Promise<boolean> | 切产品、租户/项目上下文、返回门户、关闭工作台前统一调用 |

可通过新增 Dinky 专用 props 回调适配现有 Qiankun global state。基座现有 language/theme/user/project/logout 继续复用；若采用新顶层状态字段，必须在 `initGlobalState` 时声明。不要直接透传整份业务 store 或让子应用覆盖其他产品状态。

现有 `QiankunRegist.js` 只传 publicPath/questUrl，必须补充配置合并与回调接线。公共 `routerLeaveTip` 容易在多个产品切换时残留，建议宿主维护带 appName/instanceId 的离开检查注册表，卸载只注销当前实例。

### 5.2 未保存与退出

- 将 `portalDirtyChanged` 改为 Qiankun 宿主通知并删除 iframe 分支；保留 DataStudio 的真实 dirty 来源。
- 基座当前离开提示还依赖 `routerLeaveTipConfig` 路由名单；Dinky 接入后应保证详情和所有编辑路由都被覆盖，或为已注册的离开检查单独执行，不只设置布尔值。
- 宿主菜单点击、返回门户、浏览器前进/后退、子应用内切页均覆盖离开保护；浏览器刷新/关闭另用 `beforeunload`。只在 unmount 提示已经太晚，必须在路由提交前完成确认。
- 正常离开由用户决定保存/放弃；登录失效不能被未保存提示阻塞。失效后停止业务访问，必要草稿按产品规则本地保存，不能继续调用已失效的业务接口。
- 401/4401 通知宿主统一回登录入口并去重；403 显示权限说明；网关或 Portal 暂不可用显示重试，避免把故障当作退出。
- 全局退出由基座执行现有服务端注销链路，同时通知子应用清理；单纯销毁 React 树不等于注销。Dinky 内如保留退出按钮，只发退出请求，不直接整页跳转。

## 6. 身份、项目与实时能力范围

### 6.1 延续 PORTAL 身份及权限

继续由 Dinky 服务端校验 Portal Cookie，按现有规则复用/创建业务用户，通过 mode/bootstrap/current 获取本人状态、可用本地租户、菜单和权限。前端传来的用户 ID、管理员标记、项目和菜单权限都不能替代该链路。

本阶段不新增数据库结构，不迁移原任务、角色、租户。基座菜单权限决定能否看到“流平台”入口；Dinky 原生权限决定能做什么。隐藏卡片不代替后端权限检查，Portal 管理员不自动成为 Dinky 管理员。

### 6.2 基座项目的明确处理

截图首页有当前项目，但现有 Dinky PORTAL 实现没有 Base 项目映射。首期建议流平台工作台不显示可操作的基座项目切换器，保留“Dinky 租户”选择，避免用户误认为切项目就切了实时资源空间。如框架必须显示基座项目，应标注“该项目暂不限定流平台资源”，并验证项目变化不会改变 Dinky 请求租户。

后续若要求“每个基座项目分别管理实时任务”，必须单独设计服务端项目成员校验、项目与 Dinky 空间映射、资源归属、切换原子性、存量数据迁移及后端隔离；前端 props 传 projectId 无法实现这一目标。这个需求应在项目级正式开放前完成，不能宣称首期已提供项目隔离。

### 6.3 实时能力分两条线交付

| 能力 | 当前 PORTAL 实现边界 | 本方案安排 |
| --- | --- | --- |
| 原生实时开发、任务提交、REST 运维及历史指标 | 以实际权限和既有接口开放范围为准 | 作为子应用迁移核心回归 |
| 任务运行状态、进程日志全局 WS | 已有 PORTAL 专用入口；JVM_INFO 限本地管理员 | 复用，验证挂载/卸载、重连、租户隔离及撤权 |
| SQL Gateway WebSocket、Print Table、实时指标推送、Git 构建 SSE、Flink WebUI 代理、旧 OpenAPI/Token | 现有交付说明记录在 PORTAL 关闭 | 保持能力开关和提示；按业务优先级分别完成认证/资源隔离后开放 |

“Qiankun 接入完成”不等于所有实时功能解禁。若本轮产品验收包含实时指标、结果流或 WebUI，将对应后端适配加入本轮范围，并单独估算，不能只修改前端入口开关。

现有单认证实例、自动建号防重与短缓存限制仍存在。当前配置身份缓存最长 30 秒、连接每 15 秒复核，撤销正常窗口约 45 秒加上游调用和调度时间；改成 Qiankun 不会自动改变这些约束。

## 7. 网关与发布

- 延续同源部署，Cookie 能覆盖 `/dinky-api/`，核对 Domain/Path/Secure；入口和通信中不传登录凭证。
- `/dinky/` 静态资源发布 Qiankun 新产物，旧 iframe 菜单和接线退役后保留该静态路径。保留上一版 Qiankun 产物用于版本回滚，不以旧 iframe 作为回退方案。`/dinky-api/` 后端代理继续保留。
- `/realtime` 及其子路由返回基座 HTML；`/dinky-api/` 继续按既有约定剥离前缀转发。WS Upgrade、SSE（后续开放时无缓冲）、下载与上传限制按端点核验。
- Qiankun 通过 fetch 加载 entry，检查宿主 CSP 的 connect-src/script-src/style-src/worker-src 与实际产物一致。现有 frame-ancestors/X-Frame-Options 用于 iframe 策略，不解决微前端资源加载。
- HTML 和运行配置可重新验证缓存，带 hash 的版本资源可长期缓存；保留上一版 chunk，避免新发布导致在用编辑器懒加载失败。
- 本期不因微前端迁移提升后端副本数；多实例认证和并发建号需另行验收。
- 开发环境优先通过基座本地代理实现同源联调，统一 HMR、worker、API 与 WS 路径，避免生产迁移到另一套跨域认证方式。

## 8. 双方改造清单与实施顺序

| 责任方 | 改造位置 | 交付内容 |
| --- | --- | --- |
| Dinky 前端 | package/config/build profile | Umi slave、生命周期、browser base、唯一输出标识、资源路径 |
| Dinky 前端 | `app.tsx`、`utils/portal.ts`、新增宿主适配层 | 初始化时序、挂载实例状态、路径配置、通信与错误处理 |
| Dinky 前端 | layout、RightContent、PortalGate、global.less、持久化 | 嵌入布局、租户选择局部重建、样式/缓存隔离；PortalGate 不再依赖整页 reload 完成租户选择 |
| Dinky 前端 | DataStudio、WebSocket model、编辑器/图表/上传下载 | 离开保护、连接/资源释放、worker 及路径适配 |
| 基座前端 | home、Logo 全局菜单、QiankunRegist、实际 main 页面 | 卡片及全局菜单进入、props 合并、应用范围、深链、状态桥接及失败恢复；清除 Dinky 专用 iframe 接线 |
| 基座配置管理 | 首页模块、产品/菜单、授权及 apps | 三处配置一致；仅向测试用户灰度 |
| Dinky 后端 | 现有 PORTAL 接口 | 原链路回归；新增实时功能按单独范围适配 |
| 部署运维 | 网关、静态目录、环境配置 | 同源路径、缓存、WS/CSP、双版本发布与回退 |

建议按阶段推进，先产出可评审证据再扩展范围：

1. **P0 最小技术验证**：匹配 Umi 插件；基座实际 Qiankun 版本下挂载真实 Dinky 页面；验证首次 bootstrap 路径、browser base、懒加载、Monaco worker、React 双版本共存、弹窗；反复进入退出无重复根节点/连接。结论确定后冻结构建和路由配置。
2. **P1 主链路**：卡片、产品菜单、apps、嵌入布局、PORTAL 门禁与权限、宿主通信、401/退出、未保存离开保护、深链刷新。
3. **P2 业务回归**：开发/保存/提交/运维、下载上传、实时日志、租户切换、样式和缓存、资源清理；如包含新增实时能力，同步完成相应后端任务。
4. **P3 灰度与切换验收**：测试用户/角色开放卡片和 Logo 全局菜单入口，核验监控和长时间运行；验收后清理 Dinky iframe 代码/配置并由用户下线旧路径，达到标准后扩大授权。后续演练 Qiankun 版本回滚。

### 8.1 第一阶段 iframe 退役清单

清理在 Qiankun 验收完成后执行，不提前破坏当前联调入口：

- Dinky `utils/portal.ts` 等位置：移除 Dinky iframe 的 postMessage 发送/接收、HOST_LOGOUT 监听及 window.parent 判断，改由 Qiankun 生命周期和宿主回调承担。
- 基座实际主页面：移除 `dinkyIframeBridge.js` 导入、安装/清理调用、Dinky iframe 专属 dirty/退出处理和 `/dinky/` 重载特判；未保存与退出改走新的通用机制。
- 清理仓库 `tools/portal-host` 下 Dinky 旧桥接源码副本、安装脚本及相关引用；同目录仍被新方案使用的 API/网关配置迁移保留，不能整目录盲删。
- 移除“数据集成→结构化数据接入→实时计算”旧菜单关联、Dinky `pageRefType=2` 和旧 iframe 目标配置；新入口均进入同一 Qiankun 产品。
- 同步现行部署手册、Nginx/Kubernetes 模板中 Dinky 专用 iframe 路径和嵌入配置，历史分析文档标明已被新方案替代。旧路径实际下线由用户执行。
- 基座其他产品仍使用的通用 iframe 能力保留，不将本次 Dinky 退役扩大为全基座 iframe 删除。

计划参考：在门户配置权限、环境和接口均可用、范围仅为现有能力迁移的情况下，Dinky 前端约 4–6 人日，基座前端/配置约 2–3 人日，联合回归及发布约 2–3 人日；合计约 8–12 人日，存在协同重叠。P0 建议优先安排约 1–2 人日，计入前述估算；若插件不兼容或新增项目隔离/实时端点适配，P0 后重新估算，不将其隐含在迁移工期内。

## 9. 验收与回退标准

| 验收项 | 通过标准 |
| --- | --- |
| 入口与权限 | 首页卡片及 Logo 全局菜单的“流平台”入口均进入同一工作台，授权一致、切换行为一致；非授权用户无入口，原有服务端业务权限仍生效 |
| 容器 | 网络与 DOM 确认使用 Qiankun 挂载；单个 Dinky 实例，无新增 iframe 承载主工作台 |
| 登录与租户 | 基座登录后免密码；未开通、单租户、多租户、账号切换、租户撤权及并行窗口符合既有规则 |
| 项目边界 | 不将 projectId 当 tenantId；界面和验收报告清楚说明当前无基座项目隔离 |
| 路由 | 业务深链直达、刷新、详情 query、前进后退、内部跳转正常；不被默认菜单或海豚专用逻辑覆盖 |
| 资源 | JS/CSS/字体/图标/worker 均来自预期静态前缀，API/WS 走专属前缀；不存在资源 200 实为 HTML 的情况 |
| 菜单统一 | 流平台使用基座左侧菜单组件与主题；无 Dinky 重复横向导航，无数据集成临时菜单残留；菜单权限、选中、展开、面包屑随路由及租户正确更新 |
| 样式与布局 | 基座、Dinky、其他产品互相切换后样式正常；弹层、全屏、滚动、dock 和编辑器尺寸正常；编辑器内部资源树及工具栏完整保留 |
| 编辑保护 | 保存成功后 dirty 清除；切菜单/产品/租户、返回门户、后退/刷新/关闭符合约定，不出现双重确认 |
| 实时连接 | 日志与运行状态可用且按租户/用户过滤；断网重连、退出/撤权关闭正常；卸载后无重连和旧推送 |
| 生命周期 | 建议连续 20 次进入/离开，监听、连接、定时器及编辑器对象不持续累积；旧请求不覆盖新实例 |
| 缓存 | 不覆盖基座及其他产品缓存；不同账号、租户的编辑/业务状态不串用 |
| 异常 | entry 加载失败、chunk 失效、Portal 不可用、401/403、接口超时可恢复，宿主 loading 能结束 |
| 业务 | 真实环境完成 SQL 编辑保存、授权任务提交、作业列表/详情/操作、资源上传下载等实际开放能力验收 |
| 旧接入退役 | Dinky 专用 iframe 桥接、消息监听、菜单配置及部署引用已清理；用户下线旧路径后新入口、API/WS 正常；其他产品 iframe 不受影响 |
| 发布兼容 | micro 构建正常；保留的开发/LOCAL 回归能力不因新集成被破坏，不再验收 iframe 兼容构建 |

建议记录版本号、入口首屏/可交互耗时、挂载错误、资源 404、401/403/5xx、WS 连接与关闭原因；不记录 Cookie/Token 和完整 SQL。性能目标在现有 iframe 环境测得基线后确定。

正式切换后按 Qiankun 前端版本回滚：确认未保存内容、停止新挂载并卸载连接，恢复已验证的微应用、宿主配置和菜单版本；无可用前版时暂时关闭入口并提示维护，不恢复 iframe 路径。保留 PORTAL 认证、本地用户、租户和任务数据；正常工作台卸载不主动停止已提交 Flink 作业，交互 CLI 附着作业的关闭语义在第二步单独验收。

## 10. 对接评审时收敛的产品决策

本方案按以下默认值可继续进入 P0，无需先改业务代码：

| 决策 | 本版建议 |
| --- | --- |
| 产品命名与进入方式 | 首页卡片与 Logo 全局菜单均为“流平台”，同页进入同一 `/realtime` 工作台，可返回门户 |
| 导航归属 | 基座统一渲染产品与业务菜单；Dinky 渲染业务工作区及内部工具导航 |
| 项目范围 | 首期沿用 Dinky 原生租户，显式告知不按基座项目隔离 |
| 实时能力 | 迁移现有开放能力；实时指标/结果流等解禁逐项列入额外范围 |
| 运行及回退 | 正式接入仅 Qiankun；移除 Dinky iframe 代码与配置，由用户下线旧路径；回退使用已验证的 Qiankun 版本 |

若产品要求“跟随基座项目自动切换且隔离任务”或“首期开放所有实时端点”，需在开发排期前更新本方案范围、后端设计和验收标准。

## 11. 参考与证据

- [PORTAL 开发方案](dinky-portal-mode-development-plan.md)：现有认证、原生租户和权限设计。
- [PORTAL 实施及联调说明](dinky-portal-mvp-delivery.md)：已实现行为、能力开关和已知限制；历史联调状态以实际后续验证为准。
- [现有基座前端接入手册](../deployment/dinky-portal-frontend-integration-manual.md)：iframe 部署和同源代理基础。
- Dinky：`dinky-web/config/config.ts`、`src/app.tsx`、`src/utils/portal.ts`、`src/requestErrorConfig.ts`、`src/global.less`、`src/models/UseWebSocketModel.tsx`、`src/pages/DataStudio/index.tsx`、`src/components/PortalGate/index.tsx`。
- 基座：`src/router.jsx`、`src/QiankunRegist.js`、`src/pages/home/index.jsx`、`src/pages/main/index.jsx`、`src/service/global.js`、`src/util/ConstUtil.js`、`static/main/config.json`。

本文记录设计决策，具体构建、测试和待上线事项另见现行接入手册及验证记录。第一阶段不改造后端业务能力，不在线修改数据库或发布部署。
