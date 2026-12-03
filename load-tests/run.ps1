$ErrorActionPreference = "Stop"

$scriptPath = Join-Path $PSScriptRoot "feed-200vu.js"

Write-Host "Step 1: Start the Rota server with CACHE_ENABLED=false, then press Enter to run the baseline k6 test..."
Read-Host | Out-Null

$env:RUN_NAME = "local-cache-off-200vu"
k6 run $scriptPath

Write-Host ""
Write-Host "Step 2: Restart the Rota server with CACHE_ENABLED=true, then press Enter to run the cached k6 test..."
Read-Host | Out-Null

$env:RUN_NAME = "local-cache-on-200vu"
k6 run $scriptPath

Write-Host ""
Write-Host "Done! Results saved under load-tests/results/:"
Write-Host "  local-cache-off-200vu.json"
Write-Host "  local-cache-on-200vu.json"
