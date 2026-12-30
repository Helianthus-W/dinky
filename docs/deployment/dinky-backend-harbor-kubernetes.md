# Dinky 纯后端构建、推送 Harbor 与 K8s 部署

> 当前菜单授权版本需发布后端与两份前端，并新增 `DINKY_PORTAL_PERMISSIONS_URL`。请结合[统一菜单授权手册](dinky-portal-unified-menu-authorization.md)执行；仅变更数据库地址才无需重新构建镜像。

前端已由独立 Nginx 托管：静态入口 `/dinky/`、业务路由 `/realtime/`、接口入口 `/dinky-api/`。本流程仅发布后端，不构建或复制前端。Harbor 使用 `10.200.8.212:8888`，项目名暂用 `dataops`（需先在 Harbor 创建并授权）；数据库和基座地址沿用原配置，不随镜像仓库地址变化。

## 1. 本地 Maven 构建（PowerShell，仓库根目录）

准备 JDK 11、Maven、Docker，确认 Docker 构建架构与 K8s 节点一致（例如 linux/amd64）。以下命令每一步成功后再执行下一步。使用根工程构建，避免只构建没有声明全部运行依赖的 assembly 模块。

```powershell
Set-Location D:\workspaces\code\dinky
java -version
mvn -version

mvn clean package '-Pprod,flink-single-version,flink-1.20' '-Dflink.version=1.20.2' '-Ddinky.skip.frontend=true' '-DskipTests'
if ($LASTEXITCODE -ne 0) { throw 'Maven 构建失败，停止发布' }
```

`-Ddinky.skip.frontend=true` 跳过 admin 的 `copy-static` 执行；必须配合 `clean`，清除旧的 static/target 资源。默认值为 false，原有一体化构建仍可使用。不要执行旧的 `build.cmd`，它固定了其他 Flink 版本。这里跳过单测以便打包，正式发布可去掉 `-DskipTests`。

当前版本预期产物为 `build/dinky-release-1.20-1.3.0-SNAPSHOT.tar.gz`，JDBC 驱动由 assembly 自动暂存到 `build/drivers/`。若 revision 有变化，同步修改下面的包名。Hive 和 Phoenix（HBase）COPY 已注释；Maven 暂存驱动的步骤仍保留，因此它们仍可能被下载，但不会通过这两条 COPY 进入镜像。

## 2. 构建镜像并推送（PowerShell）

每次使用新 tag。下面创建独立 Docker 上下文，仅放本次 release 和驱动，避免 Dockerfile 的通配符选中历史 release 包；不复制 `build/dist`。

```powershell
$registry = '10.200.8.212:8888'
$project = 'dataops'
$tag = 'portal-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-flink1.20-java11'
$image = "${registry}/${project}/dinky-backend:${tag}"
$release = 'build/dinky-release-1.20-1.3.0-SNAPSHOT.tar.gz'
if (!(Test-Path $release)) { throw "缺少产物 $release" }

# 查看归档，正常不应有 html/ 或 config/static/ 下的前端文件。
tar -tzf $release | Select-String '/html/|/config/static/'

$contextDir = Join-Path $env:TEMP ('dinky-backend-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$contextDir/build/drivers" -Force | Out-Null
Copy-Item $release "$contextDir/build/"
Copy-Item build/drivers/*.jar "$contextDir/build/drivers/"
Copy-Item deploy/docker/Dockerfile "$contextDir/Dockerfile"

docker build --build-arg FLINK_VERSION=1.20 --build-arg FLINK_IMAGE_TAG=1.20.2-scala_2.12-java11 -t $image $contextDir
if ($LASTEXITCODE -ne 0) { throw 'Docker 构建失败，停止推送' }
docker login $registry
if ($LASTEXITCODE -ne 0) { throw 'Harbor 登录失败' }
docker push $image
if ($LASTEXITCODE -ne 0) { throw 'Harbor 推送失败' }
Write-Host "部署镜像：$image"
```

记录 push 返回的 digest 和镜像 tag。Dockerfile 使用 Flink 1.20.2 / Java 11；现有 JDBC connector 暂存版本仍为 `3.2.0-1.19`，本次没有升级它，相关 SQL 作业需按实际使用情况做兼容性验证。

如果 Harbor 实际仅提供 HTTP，构建机器的 Docker daemon 需合并配置 `"insecure-registries": ["10.200.8.212:8888"]` 并重启（Docker Desktop 在 Docker Engine 设置中修改）。K8s 每个可能调度到的节点也要按其实际容器运行时配置该 HTTP registry；containerd 的配置位置、hosts.toml 与重启方法取决于发行版。`docker login` 或 imagePullSecret 不能代替节点运行时的 HTTP/TLS 配置。若 Harbor 提供 HTTPS，应配置信任对应 CA。

## 3. 上传纯后端 K8s 模板

新目录 `deploy/kubernetes/portal-backend/` 不含前端容器。同名 Deployment/Service/PVC 沿用原 PORTAL 资源，适合从旧双容器模板切换；之后统一使用此目录，不再 apply 旧 `portal/` 模板。

本地上传（替换 SSH 用户及服务器地址）：

```powershell
ssh deploy@K8S_ADMIN_HOST 'mkdir -p ~/dinky-deploy'
scp -r deploy/kubernetes/portal-backend deploy@K8S_ADMIN_HOST:~/dinky-deploy/
```

## 4. SSH 后准备配置（Linux Bash）

```bash
ssh deploy@K8S_ADMIN_HOST
cd ~/dinky-deploy/portal-backend
export IMAGE_TAG='替换为本次推送的tag'
sed -i "s/REPLACE_WITH_IMAGE_TAG/${IMAGE_TAG}/" kustomization.yaml
vi kustomization.yaml
vi service.yaml
kubectl config current-context
kubectl apply -f namespace.yaml
```

在 `kustomization.yaml` 中数据库已配置为 MySQL `10.200.8.211:3306/dinky`，启用 `mysql,portal` profile。PORTAL 身份、权限校验接口及公网基座地址使用 `10.200.8.134`，需要按实际环境核对。数据库必须是已初始化、与代码版本匹配的 Dinky MySQL 库；默认禁用 Flyway，不会自动建表或升级数据库。原 PostgreSQL 数据不会因切换连接配置而自动迁移。数据库用户名和密码由 `dinky-portal-db` Secret 提供，切换数据库时请同步核对。

本次数据库切换仅修改 K8s ConfigMap，无需重新 Maven 打包、构建镜像或推送 Harbor。将更新后的模板同步到服务器，保留实际镜像 newTag，然后执行 `kubectl apply -k .` 和 `kubectl -n dataops rollout status deployment/dinky-portal --timeout=12m`。Kustomize 会生成带新哈希的 ConfigMap 并更新 Deployment 引用，自动触发 Pod 重建。

`service.yaml` 使用 NodePort `30888`，供集群外独立 Nginx 访问。确认该端口未被占用且网络可达；若使用集群内网关，可改为 ClusterIP 并删除 nodePort。PVC 默认申请 20Gi RWO，首次部署需核对 StorageClass；已有 PVC 请保持原名称、容量及 storageClass，不要删除它。

首次部署才创建数据库 Secret；已有 `dinky-portal-db` 可直接复用。下面交互输入，不将密码写入仓库或命令历史：

```bash
umask 077
secret_dir=$(mktemp -d)
read -rp '数据库用户名: ' db_user
read -rsp '数据库密码: ' db_pass; printf '\n'
printf '%s' "$db_user" > "$secret_dir/username"
printf '%s' "$db_pass" > "$secret_dir/password"
kubectl -n dataops create secret generic dinky-portal-db \
  --from-file=username="$secret_dir/username" \
  --from-file=password="$secret_dir/password" \
  --dry-run=client -o yaml | kubectl apply -f -
rm -f "$secret_dir/username" "$secret_dir/password"
rmdir "$secret_dir"
unset db_user db_pass
```

Harbor 为私有项目时创建拉取凭证。服务器有 Docker CLI 时可用独立临时 Docker 配置，避免覆盖服务器现有登录；已有有效 `registry-pull` 可复用：

```bash
registry_config=$(mktemp -d)
docker --config "$registry_config" login 10.200.8.212:8888
# 登录成功后继续：
kubectl -n dataops create secret generic registry-pull \
  --type=kubernetes.io/dockerconfigjson \
  --from-file=.dockerconfigjson="$registry_config/config.json" \
  --dry-run=client -o yaml | kubectl apply -f -
rm -f "$registry_config/config.json"
rmdir "$registry_config"
```

执行前确认临时 config.json 包含 auth 信息；启用了外部凭证助手的机器需由运维用 Harbor robot 账号生成可供 Kubernetes 使用的 dockerconfigjson。服务器没有 Docker CLI 时，可在有 Docker 的机器生成 Secret 并通过安全通道导入。模板默认引用 `registry-pull`；Harbor 项目允许匿名拉取时可移除 imagePullSecrets。

## 5. 发布与验证（Linux Bash）

```bash
cd ~/dinky-deploy/portal-backend
kubectl kustomize . > /tmp/dinky-backend-rendered.yaml
# 核对镜像（initContainer 与 backend 必须相同）、环境地址及 Service 端口。
kubectl diff -k .
# diff 退出码 1 表示存在预期差异；其他错误应先处理。
kubectl apply -k .
kubectl -n dataops rollout status deployment/dinky-portal --timeout=12m
kubectl -n dataops get pods -l app=dinky-portal -o wide
kubectl -n dataops get svc dinky-portal
kubectl -n dataops logs deployment/dinky-portal -c backend --tail=200
curl -fsS http://K8S_NODE_IP:30888/api/auth/mode
```

默认单副本 `Recreate`，发布时有短暂中断。`/api/auth/mode` 返回结果用于检查服务和认证模式；还需通过基座完成登录、打开 Dinky 卡片和一次真实接口调用。

独立 Nginx 的 `/dinky-api/` 上游改为 `http://K8S_NODE_IP:30888/`（剥离 `/dinky-api/` 前缀），SQL Gateway 和结果流的 WebSocket location 也需指向同一上游，保留 Upgrade/Connection、长超时等配置。参见 `tools/qiankun/nginx-dinky.locations.conf`。不要给集群外 Nginx 配置仅集群内可解析的 Service DNS。

```bash
# 在实际 Nginx 所在服务器修改配置后执行；非系统安装请使用实际 nginx 二进制及 -c 路径。
sudo nginx -t && sudo nginx -s reload
```

后续版本修改 `kustomization.yaml` 的 newTag 再执行 `kubectl diff/apply -k .`，这样初始化容器和后端镜像会一起更新。不要只 set image backend，导致初始化容器仍引用旧镜像。

部署失败可查看事件并回滚 Deployment（回滚不恢复 Service/ConfigMap；从旧双容器架构迁移失败时，还需恢复原 Service 与配套配置）：

```bash
kubectl -n dataops describe pods -l app=dinky-portal
kubectl -n dataops rollout history deployment/dinky-portal
kubectl -n dataops rollout undo deployment/dinky-portal
kubectl -n dataops rollout status deployment/dinky-portal --timeout=12m
```

回滚后同步将部署目录 newTag 改回对应版本。不要删除 PVC、数据库或 Secret。
