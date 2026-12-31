# Dinky 菜单和操作权限统一由基座管理

本轮仅统一菜单与操作授权。Dinky 和 DS 的租户治理留到联调后统一处理；现有 Dinky 用户记录、租户成员校验、作业和资源归属继续保留。PORTAL 下不再读取 `dinky_user_role`、`dinky_role`、`dinky_sys_role_menu` 或本地菜单授权；LOCAL 独立模式保留原生机制。

## 工作台 JVM 提示修复

进入工作台后反复提示 `Cannot read properties of undefined (reading 'heapUsed')`，是页脚假定 JVM 消息始终包装在 `data['none-params']` 中，而 PORTAL 实际直接发送 JVM 对象。前端已兼容两种格式，校验数值并在无数据时显示 `--/--M`，避免空对象读取和无效进度宽度。该项修复只需发布新的 `dinky-web/dist` 到 `/opt/datalite/nginx/html/web/dinky/` 并强制刷新，无需重建后端镜像。12 项前端契约测试与生产构建已通过。菜单渲染问题需独立核对，不应通过修改角色授权处理这条指标异常。

## 进入工作台后基座菜单看不见

已在测试环境浏览器定位：菜单接口和菜单 DOM 均正常，Dinky ProLayout 的 `.ant-pro-layout-bg-list` 使用固定定位、全窗口渐变背景和 `pointer-events:none`，绘制在基座菜单、面包屑上方。因此菜单仍可被命中且计算样式正常，肉眼却看不到。修复在 `.dinky-micro-app` 内关闭该背景层，独立运行模式不受影响；与上述 JVM 修复一起发布 `dinky-web/dist` 即可，不需要重新授权或修改后端。

## 创建目录时输入自动清空

浏览器已复现：目录弹窗打开后输入名称，后台状态更新触发父组件重渲染，`values={{}}` 产生新对象，旧初始化 effect 再次执行 `resetFields()`，清空尚未提交的输入。已改为每次打开弹窗只初始化一次，并使用 `modalVisible` 作为依赖，替换原来误用的全局 `open`。创建根目录、创建子目录和目录重命名复用同一组件，均受此修复覆盖。13 项前端契约测试通过，其中验证了多次父级刷新保留输入、关闭再打开重新加载初始值。仅需更新 Dinky 前端产物，不需要重打后端镜像。

## 作业编辑器停留在骨架屏与管理员配置缺项

旧编辑器在作业详情加载后遍历 `/api/sysConfig/getAll` 的 `data.approval`，而 PORTAL 按权限过滤后可能没有该分类，抛异常后执行不到结束 loading 的代码。修复包含：

- 基座身份服务确认的 `type=0/1` 管理员，在流平台准入及租户校验通过后，具有完整接口权限和配置查看/编辑权限，不受版本化菜单目录漏项影响。普通用户仍使用基座显式权限，本地管理员 ID/标记不用于绕过权限。
- 新增 Dinky 后端 `GET /api/sysConfig/getEditorRuntime`，只返回 `{enableTaskSubmitReview: boolean}`；PORTAL 要求已授权数据开发页面和租户成员关系，LOCAL 要求登录。该接口不返回全量配置或凭据，也不授予配置管理权限。
- 作业编辑器读取上述业务状态，不再依赖全量配置。作业详情或审批状态加载失败时显示错误并结束骨架屏，不使用缺失状态默认绕过审批。

本项修改需要重新 Maven 构建并发布新后端镜像，再发布 `dinky-web/dist`（包含之前前端修复）。不需要更新基座前端、调整环境变量、执行菜单 SQL 或额外授权。新增后端业务接口须先于新前端上线。31 项后端生产源码回归测试和前端生产构建通过；测试环境尚未自动部署。

## 授权链路

基座通过 `/multiMenu/view/children` 返回当前用户已授权的流平台菜单，直接渲染左侧导航。Dinky 不再上报菜单来替代基座菜单，也不再显示本地角色/菜单管理入口。

Dinky 后端使用基座登录 Cookie 调用 `/auth/viewMyFunctionTree`（POST，表单 `systemCode=dlite`）。普通用户及租户所有者只接收 `checked=true` 且 `authStatus=0` 的权限节点；基座身份接口确认的超级管理员 `type=0`、管理员 `type=1` 则遵循基座菜单服务规则，获得权限树返回的流平台分支中的功能，无需额外绑定角色，也不受该接口的显式勾选状态限制。未返回的功能不会自动补齐，权限接口异常仍拒绝访问。该产品编码必须与基座安全中心保存功能授权时一致，通过 `DINKY_PORTAL_PERMISSION_SYSTEM_CODE` 配置；不能使用流平台子系统编码 `dlite-realtime` 代替。前端传递的角色、菜单或管理员标记不作为鉴权依据。

菜单/按钮编码采用 `dinky-menu-<原生菜单ID>`。版本化权限定义位于 `portal-menu-catalog.json`，与导入基座的 SQL 由同一个脚本生成。它是程序权限定义，不是用户、角色的映射表；日常授权只在基座操作。原生接口的权限注解继续执行，但权限集合来自基座；另外检查接口所属页面，避免仅隐藏前端菜单。

`superadmin` 名称、Dinky 本地 ID=1、本地 SuperAdmin 角色或本地 `super_admin_flag` 均不会自动绕过基座授权。管理员身份只信任服务端调用基座身份接口得到的 `type`。`dinky-platform-admin` 是基座中的实例管理权限，用于系统日志文件、实例监控、JVM 等全局操作；普通用户需显式授予，基座管理员可按上述规则取得返回的该权限，它不隐含其他页面和按钮权限。

## 1. 导入菜单定义并授权

在基座的**权限数据库**执行，不是在 `dinky` 业务库执行：

1. 原来入口 SQL 的 B 部分应已执行，确认 `t_function_dict` 有 `dinky-realtime` 根节点，`page_ref_type=3`、`children_nav=1`、`project_flag=0`、`sub_system_code=dlite-realtime`。
2. 备份该根节点及已有 `dinky-menu-*` / `dinky-platform-admin` 定义。
3. 执行 `tools/qiankun/dinky-portal-menus.mysql.sql`，核对结果后在同一连接执行 `COMMIT;`。脚本只插入/更新定义，不自动授予任何用户或角色，不删除其他产品。
4. 在基座菜单管理中检查“流平台”及其子菜单。按钮节点不显示为左侧导航，但会参与角色授权；它们的 `visible=1` 必须保留，否则基座的权限树不会包含它们。
5. 在基座角色/用户功能授权中勾选所需页面和操作，再重新登录或刷新授权缓存。

基座超级管理员、管理员无需为了接入 Dinky 补绑角色。早期版本因严格按显式勾选状态判断而返回 `Portal realtime access required` 的问题，已在 Dinky 后端修复：重新构建、推送新的后端镜像并更新 K8s 镜像 tag 即可；此项修复无需重发两份前端、重新导入菜单 SQL 或修改本地授权表。沿用权限 URL 和 `DINKY_PORTAL_PERMISSION_SYSTEM_CODE=dlite`。普通账号的角色绑定与授权流程继续使用基座既有机制。

直接执行 SQL 不会触发基座的 Redis 缓存失效。导入后可在基座菜单管理中编辑并保存“流平台”根节点（保持其配置），让现有 `editMenu` 流程清理用户功能树缓存，再完成角色授权。不要执行“主项目同步”或历史数据初始化来代替缓存刷新，也不要清空整个 Redis。

联调用管理角色可先授权流平台下所需的全部页面、配置分类与操作。普通角色按需授权：页面权限不会自动授予其下按钮。工作台中的数据源、集群、告警组等下拉选择器仍使用原生列表接口，需要对应的读取权限，即使不开放这些资源的管理菜单，也可单独授予列表/详情读取权限。

海豚配置查看对应 `dinky-menu-125`，编辑对应 `dinky-menu-132`；Dinky 环境查看/编辑为 `122/129`，资源配置查看/编辑为 `128/135`，均使用 `dinky-menu-` 前缀。还需授权“全局设置”页面 `dinky-menu-24` 及父目录。配置接口按类别校验，不能用“有一种配置的编辑权限”修改其他类别。

此前临时写入 Dinky 的角色、角色菜单关系可以保留用于回退，新的 PORTAL 鉴权不会读取它们。租户成员关系仍必须保留；本次不会自动为新用户分配租户。

## 2. 发布后端与两份前端

本轮修改了代码，**需要重新构建 Dinky 后端镜像并推送 Harbor，同时更新 Dinky 前端和基座前端**。基座服务端可复用已有接口，本轮不需要重新发布基座后端。

后端 Maven → Docker → Harbor 按 [后端发布手册](dinky-backend-harbor-kubernetes.md)执行，必须使用新 tag，不复用 `portal-20261229-175314-flink1.20-java11`。

服务器 `portal-backend/kustomization.yaml` 中补充并核对：

```yaml
- DINKY_PORTAL_VALIDATE_URL=http://10.200.8.134/dlite-portal/oauth/token/getUser
- DINKY_PORTAL_PERMISSIONS_URL=http://10.200.8.134/dlite-portal/auth/viewMyFunctionTree
- DINKY_PORTAL_PERMISSION_SYSTEM_CODE=dlite
- DINKY_PORTAL_PUBLIC_ORIGIN=http://10.200.8.134
```

身份接口与权限接口必须位于相同的服务端 origin；若改走集群 Service，两个 URL 一起调整。`PUBLIC_ORIGIN` 仍是浏览器访问基座的 origin。新版本要求配置权限接口，防止遗漏时悄悄回退本地角色。

构建前端（本地 PowerShell）：

```powershell
# Dinky 子应用
Set-Location D:\workspaces\code\dinky\dinky-web
npm run build

# 基座：本轮源码已通过安装脚本同步；再次同步时会核对文件哈希
Set-Location D:\workspaces\code\dinky
& ./tools/qiankun/install-host.ps1
Set-Location D:\workspaces\code\dataops\dataops-frontend\dlite-front-main
fnm exec --using 16.20.2 npm.cmd run build
```

将两份前端产物的**内容**分别发布到宿主机：

| 产物 | 宿主机部署目录 |
| --- | --- |
| `dinky/dinky-web/dist/` | `/opt/datalite/nginx/html/web/dinky/` |
| `dataops/dataops-frontend/dlite-front-main/main/` | `/opt/datalite/nginx/html/web/main/` |

沿用完整前端发布流程，避免保留过期 HTML；不要只更新 Dinky 而遗漏基座。当前 Docker 挂载 `/opt/datalite/nginx/html -> /usr/share/nginx/html`，因此 Nginx 配置中应使用**容器内路径** `/usr/share/nginx/html/web/dinky/` 和 `/usr/share/nginx/html/web/main/`。API 上游保持已验证的 `10.200.8.141:30888`。

服务器设置实际新镜像 tag 后：

```bash
cd ~/dinky-deploy/portal-backend
kubectl diff -k .
kubectl apply -k .
kubectl -n dataops rollout status deployment/dinky-portal --timeout=12m
kubectl -n dataops logs deployment/dinky-portal -c backend --tail=100
```

发布涉及后端及两份前端，建议在联调窗口协调切换；旧后端仍使用本地角色，不能仅导入 SQL 就认为切换完成。单副本 Recreate 会有短暂中断。回退需同时恢复对应后端镜像、前端产物和部署配置；新增基座菜单定义可保留，原 Dinky 本地角色关系不做删除。

## 3. 联调验收

### 数据源单表详情与标签主题修复

工作台左侧数据源下拉原先只在首次挂载时计算选项，异步数据源列表稍后返回时不会更新，导致偶发一直显示“暂无数据”。已改为随数据源列表重新计算；刷新工具栏和新增数据源完成后都会更新工作台共享列表。本项单独发布只需更新 Dinky 前端，不涉及后端、权限或租户规则。

MySQL BLOB/TEXT 等字段没有声明 `(n)`，原类型转换将缺失长度当作 0，进而创建 `VARBINARY(0)` 或 `VARCHAR(0)`，导致表详情和生成 SQL 接口失败。现对 BLOB 家族保留无界 BYTES、TEXT/JSON 保留无界 STRING；BINARY、VARBINARY、CHAR、VARCHAR 的声明长度不变。生成 SQL 失败时也会释放 JDBC 驱动连接。

表结构和 SQL 生成请求失败时，前端显示错误原因，不再当成空数据；切换表后旧请求不能覆盖新表。工作台单表详情卡片、标签背景与文字统一使用工作台主题变量，修复暗色文字/背景混用造成标签不可见的问题，样式限定在工作台数据源详情内。

本轮需发布新版 Dinky 后端镜像及 `dinky-web/dist/`，无需修改基座、Nginx 或数据库。验收时打开 `QRTZ_BLOB_TRIGGERS` 等含 BLOB 的表，检查表结构和“生成 SQL”均正常，并检查亮色、暗色下“表结构／数据查询／生成 SQL／控制台”标签可读。控制台原有禁用状态保留。

SQL 终端的独立操作权限、PORTAL WebSocket 端点及发布步骤见 [SQL 终端说明](dinky-portal-sql-terminal.md)。

### 任务详情、数据源空值和 SQL 提交修复

- 运维中心恢复 Dinky 原生交互：点击后直接进入 `/realtime/devops/joblist` 的状态统计与任务列表，不再展开“任务列表／任务详情”子菜单。仅在基座返回已授权的任务列表子节点时生成该直接入口，不用分组节点推导页面权限。两个权限定义和授权关系继续保留在基座。
- 任务详情依赖运行实例 ID，不能作为无参数的侧栏入口。基座展示菜单时排除任务详情、数据源详情和仪表盘布局等上下文页面，保留基座权限定义；从具体任务或运行历史进入详情。工作台及运行历史的详情链接在微前端模式使用 `/realtime/devops/job-detail?id=实例ID`，独立模式沿用 hash 路由。进入详情后侧栏仍选中“运维中心”。
- 工作台未选择数据源时，空值不再经过 `String(null)` 变成 `"null"`。有效数据源 ID 才转换为选项值；数据源选择立即同步到任务，普通 SQL 未选择有效数据源时阻止提交。
- 截图中的 `show databases();` 不符合 MySQL 语法，应改为 `SHOW DATABASES;`。提交服务保留错误响应，由编辑器持续显示失败原因；该语句的解析错误会提示去掉括号，其他方言的解析错误不显示 MySQL 专属建议。

本次修复只涉及两份前端，无需更新后端镜像或执行菜单 SQL。重新发布 `dinky-web/dist/` 到 `/opt/datalite/nginx/html/web/dinky/`，以及基座 `dlite-front-main/main/` 到 `/opt/datalite/nginx/html/web/main/`。详情授权节点仍需保留，不能通过设置 `visible=0` 代替前端展示过滤，以免基座权限树漏掉详情授权。

验收时确认侧栏“运维中心”为直接入口，从具体实例可进入详情；新建 MySQL 任务显示数据源占位提示，选定后保存、刷新仍正确；使用 `SHOW DATABASES;` 验证执行结果，错误 SQL 能在编辑器内显示原因。租户及资源归属沿用现有逻辑。

仅发布本次运维中心菜单交互调整时，只需更新基座 `dlite-front-main/main/` 内容到 `/opt/datalite/nginx/html/web/main/`；无需更新 Dinky 前端、后端或修改基座数据库。

- 有页面权限的用户显示对应左侧菜单；无该权限的用户不显示，直接打开深链接或访问相应后端接口也被拒绝。
- 仅有查看权限时配置可查看，修改被拒绝；海豚、环境、资源分别授权，普通业务用户不必提升为本地超级管理员。
- 撤销基座授权并刷新后，`/api/current` 中菜单和按钮减少；本地角色仍有权限也不能补回。Dinky 的身份/权限快照最多缓存 30 秒，WebSocket 另有最多 15 秒复核周期；基座自身权限缓存的刷新时间需按其现有机制处理。
- 基座权限接口不可达、响应异常时拒绝业务请求，不回退本地权限。
- 有基座菜单但未加入 Dinky 租户的账号仍无法进入该租户；不同租户的作业隔离继续生效。
- 原生 LOCAL 模式不依赖基座权限接口。首次联调仍需在测试环境验证基座真实返回的 `checked/authStatus` 以及缓存失效行为。

菜单定义随代码版本升级时，执行 `python tools/qiankun/generate-portal-menus.py` 重新生成 catalog 与 SQL，再审核差异。新增功能需要正常维护程序权限声明；用户与角色的授权关系只维护在基座。

统一授权版本已完成两份前端生产构建、11 项前端契约及 SQL 一致性检查、Kustomize 渲染。管理员语义修复后，29 项生产源码后端回归测试通过，包含无角色管理员、普通同名账号拒绝、权限查询异常与租户隔离。未连接测试环境执行 SQL、推送镜像或部署；真实基座权限响应和浏览器联调需在发布后验收。
