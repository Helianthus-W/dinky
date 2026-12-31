# Dinky PORTAL 模式 Kubernetes 部署方案

> 前端已独立部署，当前静态路径为 `/dinky/`，业务路径 `/realtime/*` 由基座返回。纯后端镜像发布到测试 Harbor 及 K8s 部署请使用[纯后端发布手册](dinky-backend-harbor-kubernetes.md)与 `deploy/kubernetes/portal-backend/` 模板。本文双容器、iframe 示例保留为历史记录；前端请使用[现行接入手册](dinky-qiankun-frontend-integration.md)。

适用版本：本仓库 `1.3.0-SNAPSHOT` 的 PORTAL MVP。本文与[基座前端接入手册](dinky-portal-frontend-integration-manual.md)配套使用。模板在 [deploy/kubernetes/portal](../../deploy/kubernetes/portal/README.md)。

本文提供部署设计、清单和操作步骤，尚未在目标集群执行。文中的 `example.com`、镜像仓库、数据库、Portal 服务名和端口都是占位值；不能直接用于生产。构建命令按 Linux Bash 编写，Windows 可在 Linux CI 构建镜像，再用 PowerShell 执行单行 kubectl 命令。

## 1. 部署结论与边界

采用 **1 个 Deployment、1 个副本、同 Pod 两个容器、外置数据库、PVC、ClusterIP Service**。后端运行 PORTAL 模式，Nginx 容器提供 Dinky 静态页面和接口代理。基座沿用自己的部署、数据库和登录流程。

```mermaid
flowchart LR
    U[浏览器：基座同一 HTTPS 域名] --> E[现有统一入口 / Ingress]
    E -->|现有基座路径| B[基座前端及 Portal]
    E -->|/dinky/ 与 /dinky-api/| S[ClusterIP Service :80]
    subgraph P[Dinky Pod：单副本]
      N[Nginx :8080] -->|接口去掉 /dinky-api 前缀| D[Dinky :8888]
    end
    S --> N
    D -->|固定地址查询身份| B
    D --> DB[(Dinky 原生数据库)]
    D --> V[(PVC：文件、日志、customJar)]
    D --> F[既有 Flink / 数据源]
```

| 项目 | 本期安排 |
| --- | --- |
| 身份 | Portal Cookie + 服务端身份查询，不发独立 Dinky Token |
| 本地授权 | Dinky 租户、角色、菜单继续使用原生模型 |
| 副本与更新 | `replicas: 1`、`strategy: Recreate`，短暂停机更新 |
| 数据库 | 复用现有 Dinky PostgreSQL；也可切换 MySQL，不能改接基座业务库 |
| 表结构 | PORTAL 功能无新增表/字段；Dinky 原生数据库仍需初始化并匹配版本 |
| 对外入口 | 同一基座域名下 `/dinky/` 和 `/dinky-api/` |
| 本期不部署 | Portal、Base、数据库实例、Flink 集群、Operator、全局 RBAC |

单副本是当前实现约束：自动建号使用进程内锁，兼容会话/CSRF 和连接状态在内存。不能通过 HPA、滚动更新、另一套并行 Deployment 或仅加粘性会话来替代跨实例协调。更新和重启后页面需重新加载以获取新的 CSRF 状态，WebSocket 会重新建立。

## 2. 部署前准备

### 2.1 环境清单

| 必填参数 | 示例 | 配置位置 |
| --- | --- | --- |
| Namespace | `dataops-dinky` | kustomization、Namespace；Ingress/Secret 同步修改 |
| 基座外部 Origin | `https://dataops.example.com` | `DINKY_PORTAL_PUBLIC_ORIGIN`、Ingress、基座代理 |
| Portal 内部验证 URL | `http://dlite-portal.dataops.svc.cluster.local:8080/dlite-portal/oauth/token/getUser` | `DINKY_PORTAL_VALIDATE_URL` |
| Dinky 数据库 JDBC URL | `jdbc:postgresql://postgres.example.internal:5432/dinky?stringtype=unspecified` | `SPRING_DATASOURCE_URL` |
| 数据库凭证 | 由环境提供 | Secret `dinky-portal-db`，不写入 Git/ConfigMap |
| 后端、前端镜像 | 本次代码构建的不可变 tag 或 digest | kustomization `images` |
| StorageClass / 容量 | 支持 RWO，起步 20Gi | pvc.yaml |
| TLS Secret | `dataops-tls`，位于 Dinky Namespace | Ingress 示例 |
| Ingress 控制器 | 示例为 ingress-nginx | `ingressClassName` 及其控制器专用配置 |
| Flink 版本 | 示例统一 `1.18 / 1.18.1 / Java 11` | Maven、基础镜像、extends、环境变量一致 |

Origin 必须与浏览器 `window.location.origin` 完全一致，不包含路径或尾斜线；使用非标准 HTTPS 端口时包含端口。Portal 地址要经过 Pod 网络可达，不能把浏览器看到的地址直接当作容器内可访问地址。

准备镜像拉取权限、TLS、DNS、存储、数据库备份，以及 Dinky 到 Portal、数据库、Flink、实际数据源的网络连通性。模板不附加 NetworkPolicy；若环境已有默认拒绝策略，按实际地址与端口放行 DNS、上述出站及入口到 Pod 8080，**不要给外部流量直接暴露 8888**。同 Namespace Pod 也不因 Service 是 ClusterIP 就自动隔离，必要时使用环境已有 NetworkPolicy。

### 2.2 用户与数据库准备

1. 对现有 Dinky 数据库做可恢复备份，确认版本与构建包一致。不要对已有数据库重复导入整库初始化 SQL。
2. 一次性核对 `Portal.name` 登录账号与 `dinky_user.username`。已有同名账号会保留原 ID 和业务归属，必须确认属于同一人；重复、大小写歧义、已删除/停用账号应先处理。
3. 确定首个 Dinky 管理员。Portal 管理员不会自动提权，尤其要核对本地 ID=1 对应的账号。通过审核后的离线数据整理或隔离的原生管理流程完成对应关系，并保留租户/角色关系；不能依赖普通新用户自动变成管理员。
4. 新账号自动创建后没有默认租户和角色，应由已核对的管理员在 Dinky 授权。

可由 DBA 执行以下只读检查，真实账号清单属于内部资料：

```sql
SELECT id, username, enabled, is_delete, super_admin_flag
FROM dinky_user ORDER BY id;

SELECT username, COUNT(*)
FROM dinky_user GROUP BY username HAVING COUNT(*) > 1;

SELECT LOWER(username), COUNT(*)
FROM dinky_user GROUP BY LOWER(username) HAVING COUNT(*) > 1;
```

模板默认 `SPRING_FLYWAY_ENABLED=false`，前提是数据库已经按此版本完成初始化/升级。新库或需要升级的库应在无公开流量的维护环境先审核并执行本版本原生 Flyway/SQL，再完成管理员整理，最后开放入口。可在隔离阶段由单实例启用 Flyway 执行已审核迁移，成功后按发布策略关闭自动迁移；禁止带业务流量试跑迁移。数据库初始化是原生部署步骤，不是 PORTAL 新增表需求。

## 3. 构建和发布镜像

### 3.1 构建约束

必须构建当前 PORTAL 代码，不能直接使用官方旧镜像替代。本仓库根 POM 的 Flink 依赖默认为 `1.18.1`，现有 `deploy/docker/Dockerfile` 的基础镜像默认值为 `1.20`，所以构建时务必显式统一版本。下面以 `1.18` 为例；若选 1.20，需同步调整 Maven profile、`flink.version`、基础镜像、客户端扩展和模板，不只改容器环境变量。

推荐在干净 CI 工作目录中执行，并沿用团队锁定的 Node/pnpm/Maven/JDK 版本：

```bash
# 仓库根目录；JDK 11，Node >=18，pnpm 9。
pnpm --dir dinky-web install --frozen-lockfile
pnpm --dir dinky-web run build

# 镜像打包前已单独完成测试；这里不重复运行完整测试集。
mvn -Pflink-single-version,flink-1.18 -pl dinky-assembly -am package -DskipTests

mkdir -p build/dist
cp -R dinky-web/dist/. build/dist/

# 当前 Dockerfile 的 ADD 使用通配符，build/ 中只能有本次选定的一个 release tar。
ls build/dinky-release*.tar.gz
```

当前 Dockerfile 还要求 `build/drivers/` 中具备它所有 `COPY` 指定的驱动：MySQL、Oracle、SQL Server、Phoenix、ClickHouse all、Presto、Hive standalone、Paimon bundle、`flink-connector-jdbc` 等。当前 assembly 的驱动复制与额外 Flink JDBC 驱动准备不能视为同一件事；构建前逐项检查，特别是 Flink JDBC 驱动需与选定引擎兼容。**不能使用只有 `compile` 产物的目录直接构建镜像**。沿用已有经过验证的驱动准备流水线，所有额外组件按实际使用和许可管理。

```bash
docker build -f deploy/docker/Dockerfile \
  --build-arg FLINK_VERSION=1.18 \
  --build-arg FLINK_IMAGE_TAG=1.18.1-scala_2.12-java11 \
  --build-arg DINKY_VERSION=1.3.0-SNAPSHOT \
  -t registry.example.com/dataops/dinky-backend:portal-mvp-v1-flink1.18-java11 .

docker build -f deploy/kubernetes/portal/Dockerfile.web \
  -t registry.example.com/dataops/dinky-web:portal-mvp-v1 .

docker push registry.example.com/dataops/dinky-backend:portal-mvp-v1-flink1.18-java11
docker push registry.example.com/dataops/dinky-web:portal-mvp-v1
```

生产环境将 tag 换成不可变发布标识，最好记录镜像 digest；前端基础 Nginx 镜像也可通过 `--build-arg NGINX_IMAGE=...@sha256:...` 固定。镜像构建、推送和运行是操作者步骤，本次未执行。

### 3.2 镜像自检

后端镜像应具有 `/opt/dinky/lib`、`config/application-portal.yml`、`config/log4j2.xml`、`extends/flink1.18`、数据库驱动，以及本次编译的 `org.dinky.security.portal` 类。前端镜像应包含 `/usr/share/nginx/html/dinky/index.html` 和其全部 JS/CSS/图标资源。

```bash
docker run --rm --entrypoint /bin/sh registry.example.com/dataops/dinky-backend:portal-mvp-v1-flink1.18-java11 \
  -ec 'test -f /opt/dinky/config/application-portal.yml; test -f /opt/dinky/config/log4j2.xml; test -d /opt/dinky/extends/flink1.18'

docker run --rm --entrypoint nginx registry.example.com/dataops/dinky-web:portal-mvp-v1 -t
```

## 4. 配置模板

在 [kustomization.yaml](../../deploy/kubernetes/portal/kustomization.yaml) 中替换参数；模板将配置生成带哈希名称的 ConfigMap，配置变更后触发 Pod 替换。

| 配置 | 说明 |
| --- | --- |
| `SPRING_PROFILES_ACTIVE=postgresql,portal` | 同时启用数据库及 PORTAL；不要只设置 `DB_ACTIVE=postgresql` 后漏掉 PORTAL |
| `SPRING_FLYWAY_LOCATIONS=classpath:db/migration/postgresql` | 必须明确设置。原配置引用整个 active profiles，直接组合会得到错误的 `postgresql,portal` 迁移目录 |
| `SPRING_FLYWAY_ENABLED=false` | 仅适用于已初始化、匹配版本的库 |
| `SPRING_DATASOURCE_URL` | 显式覆盖源码中的环境默认连接地址 |
| 用户名、密码 Secret | 使用 Spring 标准环境变量覆盖配置，不使用仓库中的示例凭证 |
| `DINKY_PORTAL_VALIDATE_URL` | 固定 POST 身份查询地址，不是浏览器登录页 |
| `DINKY_PORTAL_PUBLIC_ORIGIN` | 外部基座 Origin，不是 Service DNS、Pod IP 或内部 HTTP 地址 |
| `JVM_OPTS` | 示例 Xmx=2Gi、容器内存上限=4Gi，预留 Metaspace、直接内存和 Flink 客户端开销 |

使用 MySQL 时同时修改为 `SPRING_PROFILES_ACTIVE=mysql,portal`、`SPRING_FLYWAY_LOCATIONS=classpath:db/migration/mysql` 和 MySQL JDBC URL，按现有 `application-mysql.yml` 及实际 TLS/时区要求配置，核对驱动。不要只替换 JDBC URL 而保留 PostgreSQL profile。

启动脚本不使用 `auto.sh start` 的后台启动/Actuator 等待流程，而以 `exec java` 启动，使 SIGTERM 直接交给 Spring。根路径显式设为 `/opt/dinky/state`，持久化日志、tmp 等；`customJar` 单独映射同一 PVC 子目录。现有资源上传、Git 工作区等业务配置若含绝对路径，应迁移至持久化路径如 `/opt/dinky/state/resources`，并核验已有文件能找到；**不要将 PVC 覆盖到整个 `/opt/dinky`、`lib`、`config` 或 `extends`**。

镜像现有默认用户为 root，模板未强行更改后端 UID；如集群要求非 root，应先在镜像/存储中落实固定 UID 和目录权限，再调整后端及 initContainer。前端已配置 UID 101 和只读根目录。PVC 权限、存储配额、日志轮转、备份与恢复需按环境验收。

## 5. 部署顺序

### 5.1 命名空间和 Secret

先替换占位值并准备凭证。通过受控文件或集群 Secret 管理系统提供，数据库凭证文件格式为 `username=...`、`password=...` 两行，放在仓库之外并限制读权限。

```bash
kubectl apply -f deploy/kubernetes/portal/namespace.yaml
kubectl -n dataops-dinky create secret generic dinky-portal-db --from-env-file=/secure/path/dinky-db.env
```

已有 Secret 时由 Secret 管理流程更新。私有镜像仓库可复用本 Namespace 的 pull Secret，并在 deployment.yaml 中取消对应 `imagePullSecrets` 注释。TLS Secret 也必须在 `dataops-dinky` 中存在；其他 Namespace 中同名 Secret 不会自动共享。

### 5.2 渲染、审核、部署内部服务

```bash
# 本地渲染，不连接集群。
kubectl kustomize deploy/kubernetes/portal

# 目标集群 API 校验和变更预览，会连接集群但不写入资源。
kubectl apply --dry-run=server -k deploy/kubernetes/portal
kubectl diff -k deploy/kubernetes/portal

# 审核参数、镜像、存储和差异后部署。
kubectl apply -k deploy/kubernetes/portal
kubectl -n dataops-dinky rollout status deployment/dinky-portal --timeout=600s
kubectl -n dataops-dinky get pods,pvc,svc
kubectl -n dataops-dinky logs deployment/dinky-portal -c backend --tail=100
kubectl -n dataops-dinky logs deployment/dinky-portal -c web --tail=100
kubectl -n dataops-dinky exec deployment/dinky-portal -c web -- nginx -t
```

本步骤尚未公开域名入口。模板 Secret 示例和 Ingress 示例不在默认 kustomization 中，避免无意把占位凭证和公开路由一起创建。

启动/就绪探针使用无需登录的 `/api/auth/mode`，存活探针检查后端 TCP；网关使用自己的 `/healthz`。**不要沿用旧 Helm 中 `/actuator/health/*` 的探针**，PORTAL 过滤器会拦截这些路径；仅使用 `curl -s` 也不能正确判定非 2xx 错误。这些探针不是 Portal 身份、数据库及 Flink 的业务健康证明，还需下列验收。

### 5.3 内部检查和开放入口

```bash
# 在单独终端运行，仅监听本机；此处只做匿名技术检查。
kubectl -n dataops-dinky port-forward service/dinky-portal 18080:80

curl -i http://127.0.0.1:18080/dinky/
curl -i http://127.0.0.1:18080/dinky-api/api/auth/mode
curl -i http://127.0.0.1:18080/dinky-api/api/current
```

预期：页面 200；mode 为业务成功且 `data.type=PORTAL`；匿名 current 为 HTTP 401。mode 若是 LOCAL，应停止接入并修复 profile，不能把登录页出现视为部署成功。port-forward 的 localhost 域名不能代替正式同源 Cookie/Origin 登录联调。

内部检查、数据库与管理员整理完成后，按[前端接入手册](dinky-portal-frontend-integration-manual.md)选择一种入口方式：

- 已有同一 ingress-nginx 入口：替换 Ingress 示例域名、TLS Secret 和 class 后单独应用。现有基座的 `/` 和其他路径仍由原服务处理。
- 已有基座 Nginx/其他网关：按手册增加两个前缀代理，不额外创建同域冲突 Ingress。

```bash
# 仅适用于已确认采用此 Ingress 方式的环境。
kubectl apply -f deploy/kubernetes/portal/ingress.example.yaml
```

Ingress 示例没有 rewrite 注解，原路径必须到达 Nginx，再由它去掉 `/dinky-api`。若现有同域 Ingress 有正则或 rewrite 规则，先检查控制器合并规则后的效果，避免两个入口重复重写。

## 6. 上线验收和运维

| 检查 | 通过标准 |
| --- | --- |
| 模式与静态资源 | mode=PORTAL，`/dinky/`、JS/CSS、图标成功加载，刷新不回基座 404 |
| 身份 | 已登录基座免密码进入；退出或无 Cookie 返回 401；Portal 业务 401 不误判为成功 |
| 用户与授权 | 已有账号 ID 不变；新账号无默认权限；管理员授予租户角色后刷新可进入 |
| 请求隔离 | 非成员租户 403、角色权限生效；GET 变更和写请求均携带 CSRF |
| 连接 | `wss://基座域名/dinky-api/api/ws/portal/global?tenantId=...` 返回 101，无 Token 参数；运行状态和归属日志可见 |
| 页面 | 上传、下载、内部导航、全屏及未保存离开提示正常 |
| 生命周期 | 基座退出和子页面退出联动；撤权按缓存及连接复核窗口生效 |
| 重启 | 重新加载页面获取 CSRF；原生业务数据、文件、customJar 保留 |
| 外部依赖 | Portal、DB、Flink 和实际数据源使用正式网络验证通过 |

身份缓存最长 30 秒，连接每 15 秒安排复核，正常撤销窗口约 45 秒再加上游耗时及调度延迟，不是即时注销。内存 CSRF 会话约 30 分钟过期，仍持有 Portal 会话的用户遇到 CSRF 提示需要重新加载 Dinky 页面；先保存编辑内容。

SQL 终端已新增独立 PORTAL 认证和租户隔离端点，发布与授权步骤见[SQL 终端说明](dinky-portal-sql-terminal.md)。Print Table/实时指标推送、Git 构建日志 SSE、Flink WebUI 代理、旧 OpenAPI 和 Token 管理仍未开放。不要为消除页面 403 临时放行旧入口。历史边界见[实施说明](../analysis/dinky-portal-mvp-delivery.md)。

更新时提交镜像与配置版本，执行 `kubectl apply -k ...`，允许 Recreate 带来的短暂停机。不要执行扩容，日志查看同时检查 backend/web 两个容器。数据库及 PVC 分别备份，镜像 digest、配置和用户整理记录一并归档。模板禁用了自动 ServiceAccount Token；未来需要 Dinky 直接创建原生 Kubernetes Flink 作业时，另行设计限 Namespace 的 ServiceAccount/RBAC 和 kubeconfig，不直接套用宽泛集群权限。

数据库 Secret 更新后，环境变量不会自动进入正在运行的 Java 进程；在维护窗口执行 `kubectl -n dataops-dinky rollout restart deployment/dinky-portal` 并等待完成。迁移旧文件时先停止原认证实例，再将需要保留的 customJar、上传资源等复制到对应 PVC 目录，避免两个实例同时访问业务库。日志及文件清理按留存策略执行，不能以重建 Pod 代替备份。

回退以恢复上一版经过验证的 PORTAL 镜像/配置为优先，保持前后端匹配。使用 `rollout undo` 时确认历史 ConfigMap 仍存在，勿在回退窗口清理旧哈希配置。若必须回到 LOCAL，先移除公开入口并停流量/连接，再恢复受控 LOCAL 部署；不得在基座公开入口静默退回本地登录。无 PORTAL 新增 DDL，但原生版本迁移的回退需单独评估。

不要将 `kubectl delete -k deploy/kubernetes/portal` 当作普通回退命令：其中包含 Namespace 和 PVC，可能连同持久化资源一起删除。

## 7. 与现有 Helm 的关系和验证状态

仓库现有 [Helm Chart](../../deploy/kubernetes/helm/dinky/values.yaml) 未作为本次 PORTAL 专用清单使用，原因包括现有默认服务暴露方式、Actuator 探针、配置挂载及 PORTAL/Flyway 组合需要分别调整。不要同时用它和本清单管理同一组 Pod 或同一数据库上的并行认证实例。

本次已完成 Kustomize 本地渲染和清单一致性检查；未执行目标集群 API 校验、镜像构建/拉取、Nginx 容器运行和真实身份端到端验收。上述命令是部署人员后续执行步骤，不能把本地渲染通过视为已上线。
