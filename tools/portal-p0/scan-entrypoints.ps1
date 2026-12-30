$ErrorActionPreference = 'Stop'
$workspaceRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$sourceRoot = Join-Path $workspaceRoot 'dinky-admin/src/main/java'
$outputRoot = Join-Path $workspaceRoot 'target/portal-p0'
New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
# Candidate inventory only. Mapping expressions, composed routes and inherited routes require review.
$rows = foreach ($sourceFile in Get-ChildItem -LiteralPath $sourceRoot -Filter '*.java' -Recurse) {
    $lines = Get-Content -LiteralPath $sourceFile.FullName
    for ($lineIndex = 0; $lineIndex -lt $lines.Count; $lineIndex++) {
        if ($lines[$lineIndex] -match '^\s*@(RequestMapping|GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|ServerEndpoint)\b') {
            $kind = $Matches[1]
            $expression = $lines[$lineIndex].Trim()
            $nextIndex = $lineIndex
            while ($expression -notmatch '\)' -and $nextIndex + 1 -lt $lines.Count) {
                $nextIndex++
                $expression += ' ' + $lines[$nextIndex].Trim()
            }
            [pscustomobject]@{
                File = $sourceFile.FullName.Substring($workspaceRoot.Length + 1)
                Line = $lineIndex + 1
                Kind = $kind
                Expression = $expression
            }
        }
    }
}
$rows | Export-Csv -LiteralPath (Join-Path $outputRoot 'entrypoints.csv') -Encoding utf8
Write-Output "Mapping annotation candidates: $($rows.Count)"
$rows | Group-Object Kind | Select-Object Name, Count | Format-Table
