# 1. 参数
Set-Location D:\workspaces\code\dinky

$registry = '10.200.8.212:8888'
$project = 'dataops'
$imageName = 'dinky-backend'
$tag = 'portal-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-flink1.20-java11'
$image = "${registry}/${project}/${imageName}:${tag}"

# 本次 Maven 构建产物
$release = 'build/dinky-release-1.20-1.3.0-SNAPSHOT.tar.gz'

if (!(Test-Path $release)) {
    throw "缺少发布包：$release"
}

# 2. 准备独立构建目录，避免混入历史发布包
$contextDir = Join-Path $env:TEMP ('dinky-image-' + [guid]::NewGuid().ToString('N'))

New-Item -ItemType Directory -Force "$contextDir/build/drivers" | Out-Null
Copy-Item $release "$contextDir/build/"
Copy-Item build/drivers/*.jar "$contextDir/build/drivers/"
Copy-Item deploy/docker/Dockerfile "$contextDir/Dockerfile"

# 3. 构建镜像
docker build `
    --build-arg FLINK_VERSION=1.20 `
    --build-arg FLINK_IMAGE_TAG=1.20.2-scala_2.12-java11 `
    -t $image `
    $contextDir

if ($LASTEXITCODE -ne 0) { throw '镜像构建失败' }

# 4. 登录 Harbor，交互输入用户名、密码
docker login $registry

if ($LASTEXITCODE -ne 0) { throw 'Harbor 登录失败' }

# 5. 推送镜像
docker push $image

if ($LASTEXITCODE -ne 0) { throw '镜像推送失败，可直接重试 docker push $image' }

# 6. 输出部署所需信息
Write-Host "完整镜像地址：$image"
Write-Host "K8s newTag：$tag"