$ErrorActionPreference = "Stop"

$resultsDir = Join-Path $PSScriptRoot "results"
New-Item -ItemType Directory -Force -Path $resultsDir | Out-Null

$scriptPath = Join-Path $PSScriptRoot "feed-200vu.js"
$cacheOffOut = Join-Path $resultsDir "cache-off.json"
$cacheOnOut = Join-Path $resultsDir "cache-on.json"

Write-Host "Step 1: Start the Rota server with CACHE_ENABLED=false, then press Enter to run the baseline k6 test..."
Read-Host | Out-Null

k6 run --summary-export $cacheOffOut $scriptPath

Write-Host ""
Write-Host "Step 2: Restart the Rota server with CACHE_ENABLED=true, then press Enter to run the cached k6 test..."
Read-Host | Out-Null

k6 run --summary-export $cacheOnOut $scriptPath

Write-Host ""
Write-Host "Done! Results saved to:"
Write-Host "  $cacheOffOut"
Write-Host "  $cacheOnOut"
