param([string]$HostRoot = 'D:/workspaces/code/dataops/dataops-frontend/dlite-front-main')
$ErrorActionPreference = 'Stop'
$resolvedHost = (Resolve-Path -LiteralPath $HostRoot).Path
if (-not (Test-Path -LiteralPath (Join-Path $resolvedHost 'src/QiankunRegist.js'))) { throw 'Not a DataOps host project' }
$sourceRoot = Join-Path $PSScriptRoot 'host'
$hashes = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'host-original-hashes.json') | ConvertFrom-Json -AsHashtable
$installedPath = Join-Path $PSScriptRoot 'host-installed-hashes.json'
$installed = if (Test-Path -LiteralPath $installedPath) { Get-Content -Raw -LiteralPath $installedPath | ConvertFrom-Json -AsHashtable } else { @{} }
$files = Get-ChildItem -LiteralPath $sourceRoot -File -Recurse
# Check all preconditions before any write. Refuse overwriting concurrent changes.
foreach ($file in $files) {
    $relative = [IO.Path]::GetRelativePath($sourceRoot, $file.FullName).Replace('\', '/')
    $destination = [IO.Path]::GetFullPath((Join-Path $resolvedHost $relative))
    if (-not $destination.StartsWith($resolvedHost + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid destination' }
    if (Test-Path -LiteralPath $destination) {
        $actual = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
        $prepared = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
        if ($actual -ne $prepared -and $hashes[$relative] -ne $actual -and $installed[$relative] -ne $actual) { throw "Host changed since preparation: $relative" }
    }
}
foreach ($file in $files) {
    $relative = [IO.Path]::GetRelativePath($sourceRoot, $file.FullName)
    $destination = Join-Path $resolvedHost $relative
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
    Copy-Item -LiteralPath $file.FullName -Destination $destination
    $installed[$relative.Replace('\', '/')] = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
}
$legacy = [IO.Path]::GetFullPath((Join-Path $resolvedHost 'src/pages/main/dinkyIframeBridge.js'))
if (-not $legacy.StartsWith($resolvedHost + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid legacy path' }
if (Test-Path -LiteralPath $legacy) { Remove-Item -LiteralPath $legacy }
$installed | ConvertTo-Json | Set-Content -LiteralPath $installedPath
Write-Output "Installed Qiankun host source at $resolvedHost; no live deployment or menu data changed."
