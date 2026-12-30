# Dinky PORTAL 模式开发方案

版本：v0.3（基座能力化、复用登录账号），2026-12-29。状态：P0本地原型通过，PORTAL MVP 代码已实施，真实登录态、数据库及浏览器端到端验收待执行。实际开关与能力限制见[实施及联调说明](dinky-portal-mvp-delivery.md)。

适用：当前Dinky `1.3.0-SNAPSHOT`及DataOps基座Portal、主前端。本文为当前实施依据，替代v0.1项目对接及v0.2新增身份映射表的设计。

## 1. 本期目标与职责边界

**本期完成Portal统一登录身份、Dinky原生鉴权和基座iframe前端接入。Dinky继续管理自己的租户、目录、任务、成员与角色；基座项目和授权模型的对接放到后续阶段。**

**PORTAL模式下Dinky是基座提供的一项能力，不再运营独立账号体系。用户注册、账号创建、密码、账号停用/删除以基座为准；Dinky本地用户只是承载任务归属、租户角色关联和审计的业务记录。**

Dinky主要通过“租户＋目录＋任务”组织业务内容，Git项目也不是基座业务项目。“使用Dinky自己的项目管理”在本期具体指保留上述原生方式，不新增业务项目实体。

| 能力 | 本期职责 |
| --- | --- |
| 注册、账号创建、密码、登录、停用/删除、全局退出 | 基座Portal |
| 本地业务用户维护 | 按Portal返回的登录账号查询dinky_user，不存在时自动创建 |
| 租户、目录、任务及成员 | Dinky原生管理 |
| 角色、菜单、按钮、接口权限 | Dinky原生角色权限和业务约束 |
| 页面承载 | 基座现有iframe菜单 |
| Base项目、成员、角色及功能码映射 | 后续阶段，本期不调用Base项目接口 |

本期“统一登录鉴权”是所有浏览器业务访问先验证Portal身份，再执行Dinky原有授权；**不承诺在基座一个地方配置全部Dinky业务权限。**

本期不新增身份映射表，不变更两侧现有用户表结构，不增加PortalProjectClient、基座项目选择器、X-Portal-Project-Id、外部空间/角色映射；不引入IAM/OIDC、密码同步或完整Qiankun子应用改造。

首次访问自动维护业务用户，不代表自动授予使用权限。Dinky管理员保留分配租户和角色的能力，不再通过Dinky注册、创建另一套可独立登录的人员账号。

## 2. 已验证结论与可复用能力

[P0报告](dinky-portal-p0-validation-report.md)记录25项通过检查，包括32个并发HTTP请求和12个并发WebSocket握手。真实匿名接口已连通，已登录正向联调待共同执行。本期只需补Portal正向契约验证，Base不再是发布依赖。

| 已有能力或发现 | 本期采用方式 |
| --- | --- |
| 海豚PORTAL远程验证Cookie | 沿用身份源、JSON检查、超时、有界缓存 |
| 海豚按PortalUser.name关联本地用户 | 本期沿用；已确认name指登录账号，常规用户编辑明确禁止修改 |
| Sa-Token服务端Storage注入已验证 | 保留StpUtil和注解，不向浏览器签发Dinky Token |
| Undertow内部Handler能向JSR-356传递身份 | 专门适配真实连接端点 |
| 基座已有pageRefType=2及iframe容器 | 直接复用，补菜单、代理与最小消息联动 |
| DAO安装自动init、删除访问TokenMapper | 拆分运行时存储与旧Token恢复/持久化 |
| 原生tokenInfo暴露内部Token | PORTAL禁用输出，前端移除依赖 |
| 原生concurrent=false挤掉内部会话 | PORTAL使用concurrent=true、share=false |

基座实际路由加载pages/main/index.jsx，应修改实际执行路径，不修改历史备份或未使用的App实现。

参考源码：

- [海豚认证](D:/workspaces/code/dataops/dolphinscheduler/dolphinscheduler-api/src/main/java/org/apache/dolphinscheduler/api/security/impl/portal/PortalAuthenticator.java)
- [基座登录账号查询](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/web/user/mapper/UserInfoMapper.xml:80)
- [基座编辑时排除账号更新](D:/workspaces/code/dataops/dataops-backend/dlite-portal/web-server/src/main/java/com/dlite/portal/web/user/service/impl/UserInfoServiceImpl.java:89)
- [基座实际路由](D:/workspaces/code/dataops/dataops-frontend/dlite-front-main/src/router.jsx:5)
- [iframe类型](D:/workspaces/code/dataops/dataops-frontend/dlite-front-main/src/util/ConstUtil.js:42)
- [setIframe](D:/workspaces/code/dataops/dataops-frontend/dlite-front-main/src/pages/main/index.jsx:508)
- [iframe容器](D:/workspaces/code/dataops/dataops-frontend/dlite-front-main/src/pages/main/index.jsx:1211)

## 3. 总体流程

```mermaid
sequenceDiagram
    participant H as 基座主页面
    participant B as Dinky iframe
    participant F as Dinky认证适配层
    participant P as Portal
    participant D as Dinky业务服务
    H->>B: iframe加载同源Dinky页面
    B->>F: 初始化，携带Portal Cookie
    F->>P: POST token/getUser（允许有界身份缓存）
    P-->>F: 已验证用户
    F->>D: 按登录账号查询或自动创建业务用户，查询本地租户关系
    F-->>B: 已就绪 / 选择租户 / 未开通
    B->>F: 业务请求＋选择的Dinky租户ID
    F->>F: 验证身份、启用状态、租户成员，绑定请求上下文
    F->>D: Sa-Token及原生权限检查
    D-->>B: 业务结果
    F->>F: finally清理身份与租户上下文
```

租户ID只是选择意图，不能当作授权凭证。Portal组织租户字段本期只作身份资料，不自动转换为Dinky租户或推导成员、管理员权限。

## 4. 后端认证与Sa-Token兼容

### 4.1 待开发组件

建议增加org.dinky.security.portal：

| 组件 | 职责 |
| --- | --- |
| PortalAuthProperties | LOCAL/PORTAL、Portal地址、Cookie、超时、缓存、复核配置 |
| PortalCredentialResolver | 唯一基座凭证提取、重复/冲突Cookie处理，不接受URL登录Token |
| PortalIdentityClient / PortalIdentity | 验证Portal，输出无凭证身份对象 |
| PortalUserProvisioningService | 按已验证登录账号查询或自动创建本地业务用户，保留原用户ID，无映射表 |
| PortalRequestContext | 本次用户、本地租户和有效角色/菜单 |
| PortalAuthenticationFilter | 认证、初始化/业务入口分类、租户校验、finally清理 |
| PortalSaTokenBridge | 将已认证请求适配成现有StpUtil身份 |
| PortalConnectionRegistry | 管理外部会话、用户/租户与连接，复核及关闭失效连接 |

### 4.2 P0已确认的接法

```java
// 仅在Portal及当前请求所需的本地资格验证后执行。
String internalToken = StpUtil.createLoginSession(
        localUserId, new SaLoginModel().setTimeout(internalTtlSeconds));
StpUtil.getStpLogic().setTokenValueToStorage(internalToken);
```

内部状态按外部会话和本地租户区分；无租户初始化使用受限上下文。PORTAL关闭浏览器Body/Header/Cookie中Dinky Token读取与响应头写入，设置is-concurrent=true、is-share=false。

不用会写Cookie/Header的普通login/setTokenValue，不返回内部凭证，不复用用户任意旧Token，不走原upsertToken固定租户/角色的持久化逻辑。状态缺失时重新校验后重建。当前无新增用户名唯一索引的计划，业务用户并发创建策略见6.2；不能沿用v0.2“映射表唯一约束保证一致”的假设。

拆分TokenService运行时DAO与dinky_sys_token读写生命周期：框架安装DAO时会自动调用init，不能仅约定“不手动调用”。不得恢复旧浏览器Token；Token信息、UserDTO、日志、管理页均不能输出内部凭证。

### 4.3 模式和管理入口

LOCAL为默认模式，保留独立应用的原有用户管理和本地/LDAP登录；接入环境显式PORTAL，关闭独立登录/注册、手工新建用户、LDAP导入、账号改名、密码修改/重置、原生浏览器Token签发及旧Token恢复。前后端同时限制，不仅隐藏按钮。机器调用默认关闭，不保留原生Token旁路。

**Dinky原生租户、成员、角色、菜单管理继续保留**，受本地管理权限控制。Portal类型0/1不自动成为Dinky全局管理员。

管理员界面保留本地业务用户列表、租户成员和角色分配，不再提供独立身份维护。已有本地enabled可保留为“Dinky能力访问暂停”控制，只能进一步拒绝访问，不能让基座已禁用的身份重新有效；不把它呈现为基座账号状态。

上线前一次性确认受信任的基座运维登录账号对应现有Dinky管理员；若原管理员不对应基座人员，则按受控初始化清单整理管理员资格，不要求保留默认admin账号作为入口。Portal类型0/1不自动提权；ID 1和superAdminFlag特判仅对已核对的本地管理员生效。上线后不增加逐用户绑定审批流程。

## 5. Portal契约与错误策略

调用POST /dlite-portal/oauth/token/getUser，只转发选定Cookie，Accept为application/json，禁止跟随重定向。业务成功值按000000解析，仅在明确兼容时接受数字0。

验证用户ID、登录账号name、类型、状态；name必须来自服务端Portal响应，不能由请求参数或iframe消息覆盖。Portal用户ID保留在当前请求和审计上下文，MVP不另行持久化身份绑定。组织租户字段不用于选择Dinky租户。成功却缺用户、字段损坏或非JSON视为协议错误。状态来自旧快照或缺失时，不能宣称已验证实时禁用。

主Cookie存在但无效不换备用凭证兜底；lvfa_token规范化转发需真实联调确认。不得从前端消息、用户名或自定义身份头直接认证。

身份成功缓存默认固定最多30秒、容量受限、以不可逆凭证摘要索引，不打印凭证；到期上游失败不能继续用旧身份。本地启用、租户成员和角色首期不跨请求长期缓存。

| 情况 | 行为 |
| --- | --- |
| 无凭证、明确失效，包括HTTP 200＋业务码401 | 归一HTTP 401，交主页面处理登录 |
| 本地停用、未开通或无租户/操作资格 | 403/明确初始化说明，不循环登录 |
| 未选择租户 | 初始化返回选择状态，普通业务接口400 |
| 非法/无权租户 | 400/403，不信任旧tenantId Cookie |
| Portal超时/服务发现不可用 | 503，可重试，不跳登录 |
| 上游成功结构无效 | 502 |
| 重复账号、未整理历史冲突/本地异常 | 409/500，不回退LOCAL或任取一条记录 |

错误保留Dinky Result结构并与HTTP状态一致。初始化响应和UserDTO不得输出内部Token或上游凭证。

## 6. 业务用户维护与原生租户鉴权

### 6.1 登录账号语义与历史整理

已核对实际链路：登录输入username → t_user_info.name → PortalUser.name → DS本地user_name；这里是登录账号，不是姓名。基座常规编辑代码将name置空后选择性更新，明确不修改账号；姓名可放在comment等资料字段。

本期采用 `PortalUser.name → dinky_user.username` 的精确账号关联，不添加前缀、不写外部ID到工号等字段、不新增绑定表。Dinky用户ID独立保留，Portal ID不覆盖它。按“登录账号稳定且不分配给其他人员”的平台约定运行；源码已证明常规编辑不改名，账号回收属于运营约定，上线说明应明确。账号需满足现有Dinky字段长度（基线username为50字符）；不截断、不自行转大小写。不同数据库排序规则可能产生大小写等价结果，查询后仍须校验账号精确一致，有歧义则拒绝并在上线整理中处理。

历史同账号视为上线前一次性数据整理：核对人员归属、大小写和重复记录、共享/系统账号及管理员，整理不一致项；确认后运行时直接复用同账号用户，不再让普通用户经历“发现同名→申请绑定”。全新环境跳过历史整理。保留原用户ID、任务负责人、成员与角色，整理操作保留审计。

基座账号删除后原会话应按Portal撤销/缓存窗口失效，Dinky拒绝新访问；保留Dinky业务记录和历史任务，不级联删除。若未来确需账号改名、回收或增加多个身份源，先设计迁移策略，不静默套用当前账号关联。

### 6.2 无结构变更的自动维护

**本期两侧均无新增表、字段和索引的计划。** Dinky复用dinky_user、dinky_user_tenant、dinky_user_role及角色菜单关系；Base/Portal无需新增身份关联结构。新用户记录、管理员分配关系及基座iframe菜单配置属于已有结构中的数据写入。

按Portal验证后的账号查询：唯一有效本地用户存在则复用，不因接入覆盖其权限；没有则创建普通业务用户，无本地密码、非超级管理员、不默认分配租户或角色。昵称采用可用的展示资料，无资料时显示账号；展示资料变化不能重建用户。已停用、逻辑删除或存在多个同账号结果时拒绝并由管理员处理，不自动复活或随意匹配。

新增专用自动维护路径，不能复用当前会填默认密码的普通新增用户方法。可在代码中扩展PORTAL用户类型（现有user_type是整数，无需DDL），但不能仅靠类型识别已复用的历史用户；PORTAL模式全局身份入口限制始终生效。原用户密码不参与PORTAL认证，历史密码清理和LOCAL回退需受控执行。

当前MySQL/PostgreSQL基线没有username唯一约束，不能宣称事务或查后新增天然防重。MVP按单认证实例部署，对自动创建按账号加锁，锁内再查、事务化创建；单实例内并发必须测试。多认证实例自动创建须先接入经过验证的跨实例串行化能力（如现有基础设施支持的成熟分布式锁并覆盖重试/失效），或采用停写期间预置账号记录的受控流程。该条件未满足时不开放多实例自动创建；不为满足双实例验收而隐式新增索引。若后续决定增加唯一约束，作为单独DDL变更评估。

首次创建后无本地租户/角色时，只能访问本人初始化、开通说明和退出；管理员分配权限后进入。这是Dinky能力授权，不是第二次注册或创建另一套登录账号。

### 6.3 初始化及租户选择

新增不依赖tenantId Cookie的本人初始化接口，返回READY、TENANT_SELECTION_REQUIRED或ACCESS_NOT_PROVISIONED及服务端过滤的租户列表。

- 没有租户或有效业务授权：说明“尚未开通访问权限，请联系Dinky管理员”，可细分待分配租户/角色。
- 唯一可用租户：自动选择并加载原生用户信息。
- 多个可用租户：复用Dinky选择器，由后端验证成员关系。

租户业务HTTP请求携带X-Dinky-Tenant-Id，只作选择意图。当前选择保存在页面状态或命名空间化sessionStorage（dinky.portal.*），不改基座存储、不用全站Cookie选择租户。与旧Cookie冲突时只采用经校验Header。

chooseTenant保留选择校验用途：验证存在、可用、成员关系并返回当前页信息，不再修改按用户共享currentTenant。用户、租户、角色、菜单按请求重建，避免同用户多窗口覆盖。

### 6.4 本地权限执行

```text
Portal身份有效
AND Dinky本地用户启用
AND 属于所选Dinky租户
AND 原生角色/菜单/接口权限允许
AND 资源租户归属、负责人、审批等约束通过
```

保留原生权限码、负责人检查及管理能力，查询角色/菜单限定当前租户，避免其他租户权限叠加。前后端使用相同有效权限；已登录不等于管理员。

复核实际开放REST、连接、资源引用的入口，确保接入不绕过原有授权；直接影响上线的原有缺口需补充或禁用相应能力。本期不建设基座功能码目录、策略中心或新的全量RBAC。

TenantContextHolder和身份入口先清理、成功后设置、finally清理；异步任务显式传递最小执行上下文并清理。目录不承担隔离边界，资源引用仍须验证租户归属。

## 7. 前端：复用已有iframe菜单

### 7.1 菜单与布局

基座MENU_METHOD_IFRAME=2，实际主页面支持一级/子菜单嵌入，无需新建通用容器或注册Qiankun子应用。建议配置如下，编码以基座规范为准：

```json
{
  "code": "dinky",
  "name": "实时计算",
  "pageRefType": 2,
  "router": "/realtime",
  "url": "/dinky/#/"
}
```

router是主门户导航，url是iframe页面，两者分开避免递归嵌入。菜单不启用基座项目选择，主门户入口权限不自动转换为Dinky业务权限。

首期保留Dinky内部菜单、租户切换和原生布局，不同步Base项目、主题或语言，不要求主门户地址实时反映iframe内部路由；刷新可回到配置入口。顶栏精简和完整路由联动后续按体验单独做。

### 7.2 同源路径和资源

建议/realtime返回主门户、/dinky/提供Dinky静态页面、/dinky-api/转发后端。按显式清单覆盖原/api/**、/openapi/**、WebSocket等端点；Dinky SPA资源回退不能返回基座index.html。

Cookie自动随同源请求携带，不通过URL或postMessage传Token。统一publicPath、API和WS基础地址，移除硬编码/api/ws/...、/#/user/login。代理处理Upgrade、SSE无缓冲、下载和Cookie域/路径。

检查CSP frame-ancestors、X-Frame-Options允许预定同源父页面，不放开任意来源。不盲目加sandbox破坏脚本/下载能力；嵌入权限按需要配置。

### 7.3 Dinky启动与切换

1. app.tsx读取模式，PORTAL调用bootstrap，处理未开通/选择租户/就绪，不显示本地登录或LDAP表单。
2. 所选本地租户存当前页，业务请求附租户Header；复用租户选择与切换组件。
3. current按请求返回兼容UserDTO，菜单/按钮来自服务端有效权限，不采用父页面用户名或管理员标志。
4. 启动/换用户只清理本产品认证缓存，不用localStorage.clear；关闭PORTAL原Token倒计时和tokenValue依赖。
5. 租户切换取消旧请求、关闭连接、清数据再重建；用请求代次丢弃迟到响应，多窗口互不覆盖。
6. 顶栏保留本地租户选择，账号取Portal.name，显示资料另行展示；独立注册、新建账号、改名、密码和Token入口按模式隐藏且后端禁用，保留租户/角色授权。

### 7.4 最小消息协议与退出

现有iframe没有专门认证消息通道，在实际pages/main/index.jsx补充：

| 消息 | 方向 | 用途 |
| --- | --- | --- |
| DINKY_READY | 子→主 | 展示初始化完成状态 |
| DINKY_AUTH_REQUIRED | 子→主 | 401由主页面统一转基座入口 |
| DINKY_LOGOUT_REQUEST | 子→主 | Dinky点击退出时调用基座现有退出链路 |
| HOST_LOGOUT | 主→子 | 清理状态、关闭连接 |
| DINKY_DIRTY_CHANGED | 子→主 | 将未保存状态接入主菜单离开确认 |

消息有固定命名空间/版本；主页面校验origin及source等于当前iframe.contentWindow，子页面验证父页面来源，发送指定targetOrigin，登录/退出去重。消息不传凭证，不断言身份、提升权限或接受任意跳转URL。

iframe不接收Qiankun状态订阅，不能假设现有退出与未保存提示会自动生效。现有setIframe会重载，切换前需接入离开确认，避免丢失编辑内容；行为按Dinky菜单标记限定，不影响其他iframe。

嵌入时401交主页面处理，避免iframe内显示基座登录页；独立访问时使用配置的固定基座入口和退出流程。403显示说明，502/503重试。仅清理Dinky或跳回门户不等于注销Portal。

原有iframe按需补allowFullScreen，验收全屏、下载、弹窗、快捷键、编辑器尺寸、刷新和未保存离开提示。

## 8. 接口调整

新增路径均为建议；敏感GET响应禁止共享缓存。

| 接口 | LOCAL | PORTAL |
| --- | --- | --- |
| 新增GET /api/auth/mode | 返回LOCAL | 模式、固定入口、开关，无凭证 |
| 新增GET /api/portal/bootstrap | 禁用 | 只需Portal认证，返回本人开通状态与可用租户，无Token |
| POST /api/login | 原本地/LDAP | 拒绝本地登录 |
| GET /api/current | 原行为 | 租户Header＋成员检查，返回请求级UserDTO，不要求tenantId Cookie |
| POST /api/chooseTenant | 原行为 | 校验本地租户，不写按用户共享上下文 |
| GET /api/tokenInfo | 原行为 | 禁用或只返回无凭证模式信息 |
| DELETE /api/outLogin | 原行为 | 清兼容状态/连接；全局注销另走Portal退出链路 |
| 新增/api/ws/portal/global | 禁用 | Cookie认证WebSocket入口 |

bootstrap、租户选择是明确的无租户已认证入口，仍检查本人及本地启用状态；其余租户业务接口无上下文拒绝。管理接口按明确原生管理权限分类执行。

## 9. 连接与特殊入口

生产通过UndertowDeploymentInfoCustomizer挂载P0确认的内部Handler，不能只依赖MVC拦截器或共享Configurator属性。

- 全局WebSocket：Cookie身份＋非敏感本地租户查询选择，验证Origin和成员；订阅、推送按连接绑定租户和权限过滤。
- SQL Gateway：PORTAL不接受旧Token参数；验证本地租户集群资格、地址白名单、执行权限，连接操作绑定身份/租户。
- 活跃SSE：按真实路由改造Cookie/租户选择、周期复核和回调线程上下文，不只改主体方法被注释的SseController。
- 下载、Flink代理、开放接口：统一身份和本地资源归属检查，无隐式Token旁路。

每15秒复核Portal及本地用户/租户资格，允许剩余有效期内的30秒身份缓存；默认退出窗口约30＋15秒加有界网络检测时间。本地撤权于下次复核生效，操作/订阅时检查功能权限。更严格窗口需降低缓存或主动撤销。

失效关闭4401、撤权4403、上游不可用1013，停止推送、释放资源。退出不自动停止已提交Flink作业，仍按原生业务规则管理。

## 10. 配置与部署

建议新增配置：

```yaml
security:
  authentication:
    type: PORTAL
    portal:
      validate-url: ${DINKY_PORTAL_VALIDATE_URL}
      public-origin: ${DINKY_PORTAL_PUBLIC_ORIGIN}
      login-entry: /portal
      logout-url: /dlite-portal/portal/portal-logout
      cookie-name: dlite_login_token
      alternate-cookie-name: lvfa_token
      connect-timeout-ms: 3000
      read-timeout-ms: 5000
      cache-ttl-seconds: 30
      cache-max-entries: 10000
      connection-recheck-seconds: 15
```

Portal用受控配置地址，禁止用户决定上游；本期不依赖Base或新增Eureka集成。Dinky尚无海豚DiscoveryRouting能力，不能只填逻辑服务名就认为可用。

Cookie写请求加CSRF Token，Origin/Referer补充，CORS不替代CSRF。应用独立执行认证；记录上游耗时、缓存命中、401/403/503、账号重复或创建失败、连接原因、操作审计，不记录凭证或完整用户资料。

## 11. 文件级改造与任务

| 模块 | 改造 |
| --- | --- |
| security/portal、模式配置 | Portal客户端、按登录账号维护业务用户、租户上下文、过滤器、兼容层 |
| SaTokenConfigure/AppConfig/异常处理 | 模式装配、精确入口分类、错误归一、CSRF |
| TokenService和Token管理 | 拆分持久化，不恢复/输出独立凭证 |
| UserInfoContextHolder/UserServiceImpl/AdminController/UserController | 自动维护、bootstrap、请求级DTO、租户校验；PORTAL关闭手工建号/改名/密码和身份删除入口 |
| TenantInterceptor/TenantContextHolder/Role/Menu查询 | 本地成员和角色范围、线程清理、保留原生管理 |
| 原生UserMapper、UserType及上线整理工具 | 按账号查询、并发创建与类型适配、历史账号/管理员一次性整理；无新表或DDL |
| WebSocket/SQL Gateway/SSE/下载代理 | Cookie、租户资源、持续复核 |
| app.tsx/请求配置/登录退出/权限Hooks/AvatarDropdown | PORTAL初始化、本地租户、菜单和错误行为 |
| UseWebSocketModel/SQL Terminal/资源路径 | 移除Token URL、统一路径、租户切换重连 |
| 基座菜单及实际pages/main/index.jsx | pageRefType=2、消息协议、退出、离开提示、全屏 |
| 网关及前端构建配置 | 主导航/静态资源分离，REST/WS/SSE/下载代理 |

| 阶段 | 完成标志 |
| --- | --- |
| P0技术验证 | 本地25项通过；剩余Portal已登录契约，Base移出本期门槛 |
| P1身份闭环 | 模式、Portal、按账号复用/自动创建、兼容、bootstrap，独立建号/密码/认证旁路关闭 |
| P2原生租户权限 | 历史及管理员一次性整理、原生成员角色管理、选择及请求隔离，无Base新模型 |
| P3前端与连接 | 复用iframe、同源路径、消息联动、连接和下载代理，MVP可用 |
| P4发布验收 | 真实Portal、iframe、多租户、单实例并发创建/重启、故障和LOCAL回归；多实例按6.2条件另验收 |

P1/P2可在隔离环境开发验证，发布前完成Portal正向契约与退出联调。未适配能力必须前后端一起关闭，不能临时沿用旧认证入口。

## 12. 验收、发布及回退

| 类别 | MVP验收 |
| --- | --- |
| 身份 | 基座登录后iframe免密码，独立入口验证；无效Cookie/伪造头/仅旧Token拒绝 |
| 账号与开通 | 已有同账号保留原ID/任务/权限；不存在自动创建；无默认密码/角色；重复/已删除/长度和大小写歧义处理；未开通说明与管理员授权 |
| 身份职责 | PORTAL无独立注册/手工建号/账号改名/密码重置；基座账号失效则拒绝；本地记录保留用于审计 |
| 本地租户 | 单租户直入、多租户选择、非成员/伪造tenantId拒绝，多窗口不串租户 |
| 原生权限 | UI/接口一致，原有权限及负责人约束生效，Portal管理员不自动提权 |
| 兼容 | 无Token泄露/恢复，异常和线程复用清理 |
| iframe | 一级/子菜单、刷新/内部导航、全屏/下载/弹窗/编辑器、未保存提示 |
| 消息/错误 | 校验origin/source，去重；401主页面处理、403说明、502/503重试，无循环登录 |
| 连接/退出 | 越权拒绝、租户重连、撤权后停止推送；Portal全局退出在约定窗口拒绝访问 |
| 故障/部署 | 上游禁用和缓存语义、超时/非JSON、单实例并发创建/重启、Cookie/CSRF/嵌入头/代理；多实例开启前补跨实例防重验证 |
| 数据结构 | 两侧无新增表/字段/索引脚本；原有表数据写入及菜单配置正常，旧用户关系不因纳管被覆盖 |
| 回归 | LOCAL本地/LDAP及既有认证功能在LOCAL保持可用 |

单元测试覆盖客户端/业务用户查询和自动创建，集成测试覆盖过滤器/Sa-Token/事务/上下文及并发防重，端到端覆盖真实iframe、连接与退出；P0原型不能代替真实应用验收。

发布前备份原生用户、租户角色和任务关系，核对基座登录账号、历史账号及受信任管理员，执行经审阅的一次性数据整理并在隔离入口验证；无身份映射表迁移。核对实际数据库约束与字符长度，MVP默认单认证实例。Portal身份/退出及禁用策略是上游依赖，Base项目契约不再是发布条件。

回退先停流量/连接再切LOCAL，不在同一入口混用两种模式；无新增表需要回滚，不删除业务用户或重置ID。自动创建用户不因回退获得本地密码，账号类型与LOCAL登录入口必须拒绝其独立登录；已有历史账号的LOCAL恢复按受控备份和原有策略执行。

## 13. 后续与交付状态

后续独立设计Base项目/成员接入、空间映射、角色/功能码统一、资源共享、Qiankun或IAM演进；届时再评估Base项目与Dinky租户关系和是否需要稳定外部ID绑定。当前按登录账号复用本地业务用户，不预建身份映射结构。

PORTAL 身份链路、本地用户维护、租户角色隔离、iframe 桥接与受限连接端点已实施；配置、验证证据和暂未开放能力见[实施及联调说明](dinky-portal-mvp-delivery.md)。P4 真实环境验收尚未完成，不能以本地测试代替上线结论。[源码分析](dinky-dataops-auth-integration.md)和[P0报告](dinky-portal-p0-validation-report.md)保留当时分析与实验事实；Base映射、新增身份表与逐用户绑定流程不属于本期，**当前开发和发布门槛以本v0.3为准**。
