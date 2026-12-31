param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$candidates = @()
if ($nodeCommand) { $candidates += $nodeCommand.Source }
$nvmRoots = @($env:NVM_HOME)
if ($nodeCommand) { $nvmRoots += Split-Path (Split-Path $nodeCommand.Source -Parent) -Parent }
foreach ($nvmRoot in ($nvmRoots | Where-Object { $_ } | Select-Object -Unique)) {
  if (Test-Path -LiteralPath $nvmRoot) {
    $candidates += Get-ChildItem -LiteralPath $nvmRoot -Directory -Filter 'v*' | ForEach-Object { Join-Path $_.FullName 'node.exe' }
  }
}
$node = $null
foreach ($candidate in ($candidates | Select-Object -Unique)) {
  if (-not (Test-Path -LiteralPath $candidate)) { continue }
  $version = & $candidate -p 'process.versions.node' 2>$null
  if ($LASTEXITCODE -eq 0 -and [version]$version -ge [version]'22.13.0') { $node = $candidate; break }
}
if (-not $node) { throw 'Node.js 22.13+ is required. Install or select Node 22+ first.' }
if (-not (Test-Path 'node_modules\xlsx')) {
  $npmCli = Join-Path (Split-Path $node -Parent) 'node_modules\npm\bin\npm-cli.js'
  if (-not (Test-Path -LiteralPath $npmCli)) { throw 'Run npm install using Node 22+ first.' }
  & $node $npmCli install --ignore-scripts
  if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
}
$port = if ($env:ETF_MONITOR_PORT) { $env:ETF_MONITOR_PORT } else { '8766' }
Write-Host "Node: $node"
Write-Host "ETF monitor: http://127.0.0.1:$port/"
if (-not $NoBrowser) { Start-Process "http://127.0.0.1:$port/" }
& $node 'etf-monitor\server.mjs'
exit $LASTEXITCODE
