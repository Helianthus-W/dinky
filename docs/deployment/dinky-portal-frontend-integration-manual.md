# Dinky 部署后的基座前端接入手册

> 历史 iframe 接入记录，已被[Qiankun 前端接入手册](dinky-qiankun-frontend-integration.md)替代。新版本不再提供本文桥接脚本或 iframe 接入；勿按以下旧步骤配置新版本。

适用范围：当前 DataOps 基座主前端 + Dinky PORTAL MVP，接入方式为同源 iframe。后端及 Kubernetes 资源先按[部署方案](dinky-portal-kubernetes-deployment.md)准备。

最终效果：用户在基座登录，点击“实时计算”进入 Dinky；基座负责身份，Dinky 根据本地租户及角色决定可用功能。菜单可见不等于 Dinky 已授权，两处都需要配置。

## 1. 固定访问约定

本文以 `https://dataops.example.com` 为例，替换成真实基座 Origin。

| 地址 | 负责内容 | 浏览器访问示例 |
| --- | --- | --- |
| 基座既有路径 | 基座主页面、Portal 登录、退出 | 沿用当前配置 |
| 基座自动生成的菜单路由 | 基座中的菜单导航位置 | 由父级编码和菜单编码生成 |
| `/dinky/` | Dinky 静态页面、JS/CSS/图标 | `https://dataops.example.com/dinky/#/` |
| `/dinky-api/api/…` | Dinky REST API、上传、下载 | `https://dataops.example.com/dinky-api/api/current` |
| `/dinky-api/api/ws/portal/global` | Dinky 受控 WebSocket | `wss://dataops.example.com/dinky-api/api/ws/portal/global?tenantId=1` |

基座地址栏中的菜单路由由 Portal 按父级编码和菜单编码自动生成，iframe 的实际 `src` 是 `/dinky/#/`；二者用途不同。`#` 后面是 Dinky 内部路由，不会发送给 Nginx 或 Ingress。早期约定的 `/realtime` 不需要在当前菜单表单中手填。

本期不要改成独立 Dinky 域名/端口，也不要注册为 Qiankun 子应用；当前实现的 Cookie、消息校验及 API 前缀都按上述同源路径设计。HTTPS 基座要使用 HTTPS 页面和 WSS 连接，不能 iframe 指向 `http://PodIP:8888`。

## 2. 先把两个路径接到统一入口

### 2.1 方式 A：共用现有 Ingress 入口

适用于基座域名由同一 Kubernetes Ingress 控制器承接。使用 [ingress.example.yaml](../../deploy/kubernetes/portal/ingress.example.yaml)，按环境修改 host、TLS Secret 和 class。

两个 Prefix `/dinky`、`/dinky-api` 都转发到 `dinky-portal` Service 的 `web` 端口。基座原有 `/`、Portal 和其他应用规则保留。此示例按 ingress-nginx 编写，不通用于所有 Ingress 控制器；同 host 多 Ingress 的 TLS、正则及路由合并行为要在目标控制器确认。

**Ingress 层不配置 rewrite-target，不去掉前缀**。请求链路应为：

| 浏览器发出的路径 | Ingress 到网关 | 网关到 Java |
| --- | --- | --- |
| `/dinky/index.html` | `/dinky/index.html` | 不转发，Nginx 读取静态文件 |
| `/dinky-api/api/auth/mode` | `/dinky-api/api/auth/mode` | `/api/auth/mode` |
| `/dinky-api/api/current` | `/dinky-api/api/current` | `/api/current` |
| `/dinky-api/api/ws/portal/global?tenantId=1` | 原路径及 query 保留 | `/api/ws/portal/global?tenantId=1` |

Java 应看到 `/api/…`，不能看到 `/dinky-api/api/…`，也不能丢掉 `/api`。部署模板中的 Nginx 已负责这一次重写，并保留 Cookie、Origin、CSRF/租户请求头和 WebSocket Upgrade。

### 2.2 方式 B：由现有基座 Nginx 代理到 Dinky Service

适用于基座已有统一 Nginx，入口暂不迁移到新 Ingress。基座 Nginx 在集群内时，可访问：

```text
http://dinky-portal.dataops-dinky.svc.cluster.local:80
```

若基座 Nginx 在集群外，通常不能直接解析 Service DNS 或访问 ClusterIP，应由运维提供其可达的内部负载均衡/网关地址，替换下方 upstream；不要直接暴露 Java 8888。不能同时照搬两种方案造成重复代理或循环回到自己。

以下片段合并到当前配置，不替换完整基座站点：

```nginx
# 放在 http {} 级别；若已有等效 map，可复用。
map $http_upgrade $dinky_connection_upgrade {
    default upgrade;
    '' close;
}

upstream dinky_portal_gateway {
    server dinky-portal.dataops-dinky.svc.cluster.local:80;
}

# 以下 location 放进当前基座 HTTPS server {}。
location = /dinky { return 302 /dinky/; }

location /dinky/ {
    # 无结尾 /：保留 /dinky/ 前缀，交给 Dinky 网关处理。
    proxy_pass http://dinky_portal_gateway;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_intercept_errors off;
}

location /dinky-api/ {
    # 无结尾 /：保留 /dinky-api/ 前缀，不能在这一层先剥掉。
    proxy_pass http://dinky_portal_gateway;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $dinky_connection_upgrade;
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
    proxy_buffering off;
    proxy_cache off;
    proxy_intercept_errors off;
    client_max_body_size 500m;
}
```

上述 `$scheme` 示例假设该 Nginx 终止外部 TLS；如果前面还有可信 TLS 网关，应按现有可信转发头策略传递外部 scheme。Nginx 静态解析 Service DNS 的方式可能需要在 Service 重建后 reload；不要随意删除重建已被现有代理引用的 Service。

先对合并后的实际配置执行 `nginx -t` 再发布。现有站点若有更高优先级正则、统一鉴权跳转、错误页拦截或缓存规则，核对不会把上述路径导到基座 SPA、登录 HTML 或缓存响应；特别不能将 Dinky 的 401/403 转成 HTTP 200 的登录页。

### 2.3 Cookie 和嵌入策略

- Portal 登录 Cookie 要能发送给 `/dinky-api/`，检查 Domain、Path 和 Secure；通常 Path=/。默认识别 `dlite_login_token`，兼容 `lvfa_token`。不要为 Dinky 复制、重签发或在前端读取 HttpOnly Cookie。
- Dinky 页响应允许同源嵌入：模板包含 `Content-Security-Policy: frame-ancestors 'self'` 和 `X-Frame-Options: SAMEORIGIN`。检查外层代理没有追加更严格的 `DENY` 或 `frame-ancestors 'none'`。
- 基座主页面如果已有 CSP，`frame-src`（或其回退指令）需允许 `'self'`。多个 CSP 会叠加限制，不能只加一条宽松 CSP 期望覆盖原策略。
- 复用当前 iframe 的 `allowFullScreen`。当前接入不加 sandbox；若组织要求 sandbox，需另行验证编辑器、脚本、同源请求、下载和新窗口权限，不能直接添加后假定功能完整。
- `/dinky-api/` 不做 CDN/代理缓存，不添加 `Access-Control-Allow-Origin: *` 解决问题。当前接入本来就是同源请求。

## 3. 发布带有桥接逻辑的基座前端

当前工作区已修改以下真实基座文件：

```text
D:\workspaces\code\dataops\dataops-frontend\dlite-front-main\src\pages\main\index.jsx
D:\workspaces\code\dataops\dataops-frontend\dlite-front-main\src\pages\main\dinkyIframeBridge.js
```

**本地源码已修改不代表生产基座已更新**。需按基座原有流水线发布这两个文件所属的主前端版本。此主前端产物目录由 webpack 配置为 `main/`，不是 Dinky 的 `dist/`，也不应覆盖基座整个发布目录。

```bash
cd /path/to/dataops/dataops-frontend/dlite-front-main
# 沿用该工程当前已验证的 Node 与依赖安装方式。
npm run build
# 按原有发布流程发布生成的 main/，保留基座既有路由和其他资源。
```

换到另一份未接线的基座代码时，可先审核 [install.ps1](../../tools/portal-host/install.ps1) 和 [桥接源码](../../tools/portal-host/dinkyIframeBridge.js)，确认源码锚点匹配后执行：

```powershell
# 从 Dinky 仓库根目录执行。仅用于尚未接线且与当前版本结构一致的基座副本。
./tools/portal-host/install.ps1 -HostRoot 'D:\workspaces\code\dataops\dataops-frontend\dlite-front-main'
```

脚本检测到已安装会停止，当前工作区不需要再运行。若基座版本已变化，按变更内容人工合并，不能绕过检测盲目重复插入。

发布前可检查：主页面挂载安装监听、卸载清理监听；退出基座前通知 iframe；页面离开使用未保存状态提示；iframe 有 `allowFullScreen`；Dinky 跳转不执行旧的强制 iframe reload。桥接基础检查命令：

```bash
# Dinky 仓库根目录。
node tools/portal-host/bridge.test.cjs
```

消息协议如下，**不承载账号、Cookie 或 Token，不替代后端认证**：

| 方向 | 类型 | 行为 |
| --- | --- | --- |
| Dinky → 基座 | `DINKY_READY` | 就绪通知；当前宿主无需额外处理 |
| Dinky → 基座 | `DINKY_DIRTY_CHANGED` | 更新未保存状态，离开菜单时提示 |
| Dinky → 基座 | `DINKY_AUTH_REQUIRED` | 宿主跳转既有 `/portal` 登录入口 |
| Dinky → 基座 | `DINKY_LOGOUT_REQUEST` | 宿主执行既有 `exitHandle` 退出链路 |
| 基座 → Dinky | `HOST_LOGOUT` | 清理子页面租户状态并退出当前页面 |

消息统一带 `namespace: 'dinky.portal'`、`version: 1`。双方校验 origin 和 source，宿主额外验证 iframe src 的同源 `/dinky/` 路径；不要把 `postMessage` targetOrigin 改为 `*`。

## 4. 在基座配置“实时计算”菜单

使用基座已有菜单管理功能新增一级菜单或子菜单，并分配给目标基座角色/用户。当前宿主 `setIframe(menuParam, urlKey='url')` 实际读取 `url`，并将 `router` 放到基座历史路由中。

| 菜单项 | 设置 |
| --- | --- |
| 名称 | 实时计算 |
| 编码 | 使用本环境唯一编码，例如 `dinky-realtime` |
| 打开方式 / pageRefType | iframe，数值 `2` |
| 路由 / router | 不手填，Portal 按 `allParentCode + code` 自动生成 |
| 页面地址 / url | `/dinky/#/` |
| 菜单状态 | 启用 |
| 角色/用户可见范围 | 按基座已有菜单授权配置 |

对应的关键业务字段示例（用于核对，不是直接调用后台接口的完整请求体）：

```json
{
  "name": "实时计算",
  "code": "dinky-realtime",
  "url": "/dinky/#/",
  "pageRefType": 2
}
```

菜单所属产品、父节点、排序和其他必填项沿用当前管理页面要求。本手册不直接写基座数据库，以免遗漏原有菜单关系、角色授权或缓存刷新。

保存后重新登录或按现有机制刷新基座菜单缓存，点击菜单查看 iframe src。若直接刷新自动生成的基座菜单路由，现有基座服务器需将该前端路由正确交给基座主应用处理；它不应指向 Dinky index.html，也不能被 `/dinky/` 规则抢走。

不要在 url 中添加 `${user}`、用户名、密码、Dinky Token 或 Portal Cookie。Dinky 会通过后端固定 URL 查询真实 Portal 身份，基座菜单参数不构成身份证明。

## 5. Dinky 首次开通和日常使用

1. 先使用已核对的管理员基座账号进入，确认 Dinky 本地管理员 ID 和原有关系正确。
2. 普通用户首次进入时，Portal 身份校验成功后按登录账号复用/创建 Dinky 业务用户。无租户时显示“尚未开通访问权限”，不是创建失败，不需要再注册 Dinky 或设置密码。
3. 管理员进入 Dinky 原生认证中心，使用租户成员分配、用户角色分配等现有功能，为该业务用户开通目标租户和其中的角色。
4. 用户点击“重新加载”。单租户可直接进入，多租户选择后进入；没有该租户角色/菜单仍会被拒绝，应继续检查本地授权。
5. 切换租户会重载页面并重建连接；不同窗口使用页面会话中的租户选择，后端仍逐请求检查成员关系。

不需要在基座创建 Dinky 项目映射。本期基座菜单权限负责“能否看到入口”，Dinky 权限负责“进入哪个租户、执行哪些动作”。Portal 用户删除/停用是否立即使旧会话失效取决于上游会话策略，Dinky 以验证接口结果和缓存复核窗口为准。

## 6. 部署完成后的验收操作

### 6.1 匿名检查

```bash
curl -I https://dataops.example.com/dinky/
curl -i https://dataops.example.com/dinky-api/api/auth/mode
curl -i https://dataops.example.com/dinky-api/api/current
```

页面应可加载并带同源嵌入头；mode 返回 `PORTAL`；未登录 current 返回 HTTP 401。检查页面 JS/CSS 实际 URL 均位于 `/dinky/`，而不是基座根路径或 Pod 地址。

### 6.2 浏览器正向检查

用测试用户正常登录基座后打开开发者工具。不要将 Cookie、完整 HAR 或 CSRF 值粘贴到聊天/工单，记录状态码、路径及脱敏错误即可。

| 次序 | 操作 | 观察结果 |
| --- | --- | --- |
| 1 | 点击“实时计算” | 基座地址栏为自动生成的菜单路由；iframe `/dinky/#/` |
| 2 | 检查初始化 | `/dinky-api/api/auth/mode`、`/api/portal/bootstrap` 成功，后者实际也有 `/dinky-api` 前缀 |
| 3 | 检查当前用户 | `/dinky-api/api/current` 为 200，无 password、Dinky Token 返回 |
| 4 | 检查请求头 | bootstrap 后业务请求含 `X-Dinky-Tenant-Id` 和 `X-Dinky-CSRF`；Cookie 由浏览器发送 |
| 5 | 检查新用户 | 未开通时有明确提示；授权并刷新后可进入 |
| 6 | 切租户、执行任务 | 非成员租户拒绝；角色权限生效；任务提交等 GET 请求也有 CSRF |
| 7 | 查看 WebSocket | `/dinky-api/api/ws/portal/global?tenantId=...` 返回 101，URL 不含 Token；有 PING/PONG 与授权主题消息 |
| 8 | 上传/导出/新窗口 | 路径经过正确代理，上传带 CSRF/租户头，新窗口仍在 `/dinky/` |
| 9 | 编辑后切基座菜单 | 出现未保存提示；取消保留当前编辑页 |
| 10 | 子页面退出、基座退出 | 两条退出流程均回到既有基座登录流程，旧业务请求最终拒绝 |
| 11 | 刷新、重启后刷新 | 静态资源和内部路由正常，重新取得 CSRF 并重连 |

Portal 用户身份查询需同时检查 HTTP 状态和业务 code，不能仅凭 HTTP 200 判成功。bootstrap 是唯一获取初始化身份视图和 CSRF 的业务入口；不要手动伪造请求头来完成正向验收。

## 7. 常见故障定位

| 现象 | 优先检查 |
| --- | --- |
| 基座没有菜单 | 菜单启用、所属产品/父节点、基座角色授权与菜单缓存 |
| 点击菜单后空白或基座 404 | `pageRefType=2`、`url=/dinky/#/`、服务端生成的 router、现有 history fallback |
| JS/CSS 404 或 MIME 为 HTML | 静态镜像是否包含完整 dist；是否错误交给基座 SPA；publicPath 与 `/dinky/` 前缀是否正确 |
| 请求变成 `/dinky/dinky-api/api/...` 并返回 404 | 旧前端 Axios `baseURL='.'` 与接口前缀再次拼接。已在请求拦截器将 PORTAL 的 baseURL 显式设为浏览器 Origin，重新构建发布前端镜像；不需要更换后端镜像 |
| 按钮无反馈，控制台 React #31 且参数为 `[object Error]` | 异常对象被旧提示组件当作 React 子节点渲染。新版错误提示仅提取 message，数据源弹窗捕获校验错误并提示字段；该渲染异常本身不能证明原始原因是 JDBC/权限问题，更新前端后继续查看原始提示和 Network |
| 页面被浏览器拒绝嵌入 | 主页面 frame-src、子页面 frame-ancestors、外层代理追加的 X-Frame-Options |
| mode 返回 LOCAL | profile 没有包含 portal、后端镜像旧、配置覆盖错；暂停接入排查 |
| 登录基座后 Dinky 仍 401 | Cookie Domain/Path/Secure；请求是否同源；Portal 固定验证地址是否正确；上游业务 code 是否 401 |
| 403 且提示未开通 | Dinky 本地成员、当前租户角色/菜单、账号本地启停及历史账号整理 |
| 403 且提示 Origin/CSRF | public-origin 是否等于外部 Origin；是否丢失头；会话是否过期/Pod 已重启，保存内容后重载 |
| 409 | 本地重复账号或大小写差异，按上线整理流程处理，不能创建另一份同名用户绕过 |
| 502/503 | Pod 到 Portal 网络、DNS、超时和返回格式；不能自动降级本地登录 |
| WebSocket 404/400/握手失败 | 两层代理的路径/query、Upgrade/Connection、Origin；是否误用旧 `/api/ws/global/{token}` |
| 上传 413 | 基座代理、Ingress、Dinky Nginx、Java multipart 四处限制取最小值；考虑 multipart 开销 |
| 刷新基座菜单路由失败 | 基座前端路由回退，不是 Dinky 内部 hash 路由问题 |
| 重启后文件丢失 | PVC、资源绝对路径、customJar 挂载；镜像内临时目录不能充当持久化存储 |

CSRF 会话过期或单副本更新后需要重载；全局身份撤销正常约在最长 30 秒缓存后的下一次 15 秒连接复核生效，另加上游耗时/调度延迟。Portal 自身是否销毁旧会话需联合验证，不能用“菜单已隐藏”代替退出验收。

当前 SQL Gateway、Print Table/实时指标推送、Git 构建日志流和 Flink WebUI 代理等暂未开放属于已知范围，不通过修改代理或恢复旧 Token 入口绕过。完整清单见[交付说明](../analysis/dinky-portal-mvp-delivery.md)。

## 8. 交付记录

上线时记录基座主前端版本、Dinky 两个镜像 digest、外部 Origin、Service/Ingress 配置版本、菜单编码与授权范围、首个管理员核对结果，以及本手册验收表的结果。真实凭证不要写入记录。

本次手册和模板不代表已发布基座前端、写入菜单或修改线上入口。当前本地桥接源码与基础检查已具备，实际集群、真实 Cookie 和浏览器联调仍按上述步骤完成后再下上线结论。
