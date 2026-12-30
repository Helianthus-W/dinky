param(
    [string]$JdkHome = 'D:\workspaces\develop\java\jdk-11.0.33.1',
    [string]$SpringTestJar = 'D:\workspaces\develop\apache-maven-3.9.16\repository\org\springframework\spring-test\5.3.31\spring-test-5.3.31.jar'
)
$ErrorActionPreference = 'Stop'
$workspaceRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$outputRoot = Join-Path $workspaceRoot 'target/portal-p0'
$runtimeLib = Join-Path $workspaceRoot 'dinky-admin/target/dinky-admin-1.3.0-SNAPSHOT/lib'
$adminClasses = Join-Path $workspaceRoot 'dinky-admin/target/classes'
New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
foreach ($requiredPath in @($runtimeLib, $adminClasses, $SpringTestJar, (Join-Path $JdkHome 'bin/javac.exe'))) {
    if (-not (Test-Path -LiteralPath $requiredPath)) { throw "Missing prerequisite: $requiredPath" }
}
$classpath = "$adminClasses;$runtimeLib/*;$SpringTestJar"
$productionSources = @(
    'dinky-admin/src/main/java/org/dinky/configure/AppConfig.java',
    'dinky-admin/src/main/java/org/dinky/configure/SaTokenConfigure.java',
    'dinky-admin/src/main/java/org/dinky/service/impl/TokenService.java',
    'dinky-admin/src/main/java/org/dinky/context/TenantContextHolder.java'
) | ForEach-Object { Join-Path $workspaceRoot $_ }
& (Join-Path $JdkHome 'bin/javac.exe') -encoding UTF-8 -implicit:none -cp $classpath -d $outputRoot @productionSources (Join-Path $PSScriptRoot 'PortalP0.java')
if ($LASTEXITCODE -ne 0) { throw 'P0 compilation failed' }
$productionSources | ForEach-Object {
    $hash = Get-FileHash -Algorithm SHA256 -LiteralPath $_
    "$($hash.Hash) $($_.Substring($workspaceRoot.Length + 1))"
} | Set-Content -LiteralPath (Join-Path $outputRoot 'source-hashes.txt') -Encoding utf8
& (Join-Path $JdkHome 'bin/java.exe') -cp "$outputRoot;$classpath" PortalP0 $outputRoot
if ($LASTEXITCODE -ne 0) { throw 'P0 verification failed; inspect target/portal-p0/results.txt' }
