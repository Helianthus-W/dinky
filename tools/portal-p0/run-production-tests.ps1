param(
    [string]$JdkHome = 'D:\workspaces\develop\java\jdk-11.0.33.1',
    [string]$MavenRepository = 'D:\workspaces\develop\apache-maven-3.9.16\repository'
)
$ErrorActionPreference = 'Stop'
$workspaceRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$outputRoot = Join-Path $workspaceRoot 'target/portal-production-tests'
$runtimeLib = Join-Path $workspaceRoot 'dinky-admin/target/dinky-admin-1.3.0-SNAPSHOT/lib'
$classes = Join-Path $workspaceRoot 'dinky-admin/target/classes'
$testDependencies = @(
    (Join-Path $MavenRepository 'org/springframework/spring-test/5.3.31/spring-test-5.3.31.jar'),
    (Join-Path $MavenRepository 'junit/junit/4.13.2/junit-4.13.2.jar'),
    (Join-Path $MavenRepository 'org/hamcrest/hamcrest-core/1.3/hamcrest-core-1.3.jar')
)
foreach ($dependency in $testDependencies) { if (-not (Test-Path -LiteralPath $dependency)) { throw "Missing $dependency" } }
New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
$classpath = "$workspaceRoot/dinky-admin/src/main/resources;$classes;$runtimeLib/*;" + ($testDependencies -join ';')
$terminalDependencies = @(Get-ChildItem (Join-Path $MavenRepository 'org/apache/flink') -Filter '*1.20.2.jar' -Recurse | ForEach-Object FullName)
$terminalDependencies += Join-Path $MavenRepository 'org/jline/jline/3.9.0/jline-3.9.0.jar'
$classpath += ";$workspaceRoot/dinky-client/dinky-client-1.20/target/classes;" + ($terminalDependencies -join ';')
$sources = @(Get-ChildItem (Join-Path $workspaceRoot 'dinky-admin/src/main/java/org/dinky/security/portal') -Filter '*.java' | ForEach-Object FullName)
$sources += @(
    'dinky-admin/src/main/java/org/dinky/mapper/UserMapper.java',
    'dinky-admin/src/main/java/org/dinky/mapper/TaskMapper.java',
    'dinky-admin/src/main/java/org/dinky/mapper/PortalTerminalMapper.java',
    'dinky-admin/src/main/java/org/dinky/ws/SqlGatewayHandshake.java',
    'dinky-gateway/src/main/java/org/dinky/gateway/sqlgateway/cli/SqlClientAdapter.java',
    'dinky-admin/src/main/java/org/dinky/configure/SaTokenConfigure.java',
    'dinky-admin/src/main/java/org/dinky/configure/AppConfig.java',
    'dinky-admin/src/main/java/org/dinky/context/UserInfoContextHolder.java',
    'dinky-admin/src/main/java/org/dinky/context/TenantContextHolder.java',
    'dinky-admin/src/main/java/org/dinky/context/ConsoleContextHolder.java',
    'dinky-admin/src/main/java/org/dinky/interceptor/TenantInterceptor.java',
    'dinky-admin/src/main/java/org/dinky/security/PermissionService.java',
    'dinky-admin/src/main/java/org/dinky/controller/AdminController.java',
    'dinky-admin/src/main/java/org/dinky/controller/ProcessController.java',
    'dinky-admin/src/main/java/org/dinky/controller/TokenController.java',
    'dinky-admin/src/main/java/org/dinky/controller/SysConfigController.java',
    'dinky-admin/src/main/java/org/dinky/service/impl/TokenService.java',
    'dinky-admin/src/main/java/org/dinky/service/impl/UserServiceImpl.java',
    'dinky-common/src/main/java/org/dinky/data/enums/UserType.java',
    'dinky-common/src/main/java/org/dinky/data/model/ProcessEntity.java',
    'dinky-admin/src/test/java/org/dinky/security/portal/PortalAuthenticationTest.java'
) | ForEach-Object { Join-Path $workspaceRoot $_ }
& (Join-Path $JdkHome 'bin/javac.exe') --release 8 -encoding UTF-8 -implicit:none -cp $classpath -d $outputRoot @sources
if ($LASTEXITCODE -ne 0) { throw 'Production-source test compilation failed' }
& (Join-Path $JdkHome 'bin/java.exe') -cp "$outputRoot;$classpath" org.junit.runner.JUnitCore org.dinky.security.portal.PortalAuthenticationTest
if ($LASTEXITCODE -ne 0) { throw 'Production-source tests failed' }
