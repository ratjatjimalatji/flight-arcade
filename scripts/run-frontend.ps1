<#
.SYNOPSIS
  Runs the flight-arcade frontend and proves it can talk to the backend.

.DESCRIPTION
  Before starting anything it checks the backend the way the browser will use it:
    1. GET  <api>/actuator/health   -> must answer status UP
    2. GET  <api>/flights           -> must return a JSON list (public endpoint)
    3. OPTIONS <api>/passengers from Origin http://localhost:<port>
                                    -> CORS must allow this origin and the Authorization header
  Then it starts Vite, waits until the page is served, checks that the page was
  built with the same API address, and opens the browser on it.

  Ctrl+C stops the frontend (and the mock, if -Mock started one).

.EXAMPLE
  .\scripts\run-frontend.ps1                         # API from .env.local (EC2)
.EXAMPLE
  .\scripts\run-frontend.ps1 -Api 13.48.192.0        # an IP, DNS name or full URL
.EXAMPLE
  .\scripts\run-frontend.ps1 -Mock                   # local mock API instead of EC2
.EXAMPLE
  .\scripts\run-frontend.ps1 -SmokeTest              # run every check, then stop
#>
[CmdletBinding()]
param(
  # API base URL, or just the EC2 IP / DNS name. Default: VITE_API_BASE in .env.local.
  [string]$Api,
  [int]$Port = 5176,
  # Start the local mock API (npm run mock) on port 8080 and use it.
  [switch]$Mock,
  # Start everything, run all checks, then stop and report. Exit code 0 = all passed.
  [switch]$SmokeTest,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest is much faster without the progress bar
$ProjectDir = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $ProjectDir '.env.local'
$Origin = "http://localhost:$Port"
$script:Failed = 0
$script:Started = @()

function Write-Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }
function Write-Pass([string]$Text) { Write-Host "    [PASS] $Text" -ForegroundColor Green }
function Write-Fail([string]$Text, [string]$Fix) {
  $script:Failed++
  Write-Host "    [FAIL] $Text" -ForegroundColor Red
  if ($Fix) { Write-Host "           Fix: $Fix" -ForegroundColor Yellow }
}

function Stop-Started {
  foreach ($p in $script:Started) {
    if ($p -and -not $p.HasExited) { & taskkill.exe /PID $p.Id /T /F 2>$null | Out-Null }
  }
  $script:Started = @()
}

function Test-PortInUse([int]$P) {
  [bool](Get-NetTCPConnection -LocalPort $P -State Listen -ErrorAction SilentlyContinue)
}

# 'open', 'refused' (host up, nothing listening), 'timeout' (host down or firewalled) or 'dns'.
function Test-Tcp([string]$HostName, [int]$P) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $task = $client.ConnectAsync($HostName, $P)
    if (-not $task.Wait(6000)) { return 'timeout' }
    return 'open'
  } catch {
    $e = $_.Exception
    while ($e.InnerException) { $e = $e.InnerException }
    if ($e -is [System.Net.Sockets.SocketException]) {
      switch ($e.SocketErrorCode) {
        'ConnectionRefused' { return 'refused' }
        'HostNotFound' { return 'dns' }
        'NoData' { return 'dns' }
        'TimedOut' { return 'timeout' }
      }
    }
    return 'error'
  } finally {
    $client.Close()
  }
}

function Wait-Http([string]$Url, [int]$Seconds) {
  for ($i = 0; $i -lt $Seconds; $i++) {
    try {
      $r = Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 3
      if ($r.StatusCode -eq 200) { return $r }
    } catch { }
    Start-Sleep -Seconds 1
  }
  return $null
}

# Same rules as normaliseBase() in src/api.ts.
function ConvertTo-ApiBase([string]$Raw) {
  $b = $Raw.Trim() -replace '[?#].*$', '' -replace '/+$', ''
  if ($b -notmatch '^https?://') { $b = "http://$b" }
  if ($b -match '^(.*?/flightservices)(/.*)?$') { return $Matches[1] }
  if ($b -match '^https?://[^/]+$') {
    if ($b -notmatch ':\d+$') { $b = "${b}:8080" }   # bare IP or DNS name
    return "$b/flightservices"
  }
  return $b
}

try {
  # --- Which API? ------------------------------------------------------------------
  if ($Mock) {
    $ApiBase = 'http://localhost:8080/flightservices'
  } else {
    if (-not $Api -and (Test-Path $EnvFile)) {
      $line = Get-Content $EnvFile | Where-Object { $_ -match '^\s*VITE_API_BASE\s*=' } | Select-Object -First 1
      if ($line) { $Api = ($line -split '=', 2)[1] }
    }
    if (-not $Api) { $Api = Read-Host 'API address (EC2 Public IPv4, DNS name or full URL)' }
    if (-not $Api) { throw 'No API address given.' }
    $ApiBase = ConvertTo-ApiBase $Api
  }
  # A busy port usually means another dev server is still open; use the next free one.
  if (Test-PortInUse $Port) {
    $requested = $Port
    while ((Test-PortInUse $Port) -and $Port -lt $requested + 20) { $Port++ }
    if (Test-PortInUse $Port) { throw "Ports $requested-$Port are all in use." }
    Write-Host "Port $requested is in use (another dev server?), so using $Port." -ForegroundColor Yellow
    $Origin = "http://localhost:$Port"
  }
  Write-Host "Frontend: $Origin" -ForegroundColor Yellow
  Write-Host "Backend:  $ApiBase$(if ($Mock) { '  (local mock)' })" -ForegroundColor Yellow

  Push-Location $ProjectDir

  # --- Tools --------------------------------------------------------------------------
  Write-Step 'Checking tools'
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is not installed (https://nodejs.org, version 20 or newer).' }
  Write-Pass "Node $(node -v)"
  if (-not (Test-Path 'node_modules\.bin\vite.cmd')) {
    Write-Host '    Installing packages (first run only)...'
    npm install --no-fund --no-audit | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
  }
  Write-Pass 'Packages installed'

  # --- Mock API (optional) --------------------------------------------------------------
  if ($Mock) {
    Write-Step 'Starting the local mock API'
    if (Test-PortInUse 8080) {
      Write-Pass 'Port 8080 is already in use; using whatever is running there'
    } else {
      $script:Started += Start-Process -FilePath 'node' -ArgumentList 'mock/server.mjs' -NoNewWindow -PassThru
      if (-not (Wait-Http "$ApiBase/actuator/health" 20)) { throw 'The mock API did not start on port 8080.' }
      Write-Pass 'Mock API started on port 8080'
    }
  }

  # --- Backend checks (what the browser will do) -------------------------------------------
  Write-Step "Checking the backend at $ApiBase"
  $backendUp = $false
  try {
    $health = Invoke-RestMethod "$ApiBase/actuator/health" -TimeoutSec 10
    if ($health.status -eq 'UP') { Write-Pass 'Health: UP'; $backendUp = $true }
    else { Write-Fail "Health: $($health.status)" 'Check app.log on EC2: tail -n 50 ~/app.log' }
  } catch {
    $uri = [uri]$ApiBase
    switch (Test-Tcp $uri.Host $uri.Port) {
      'timeout' {
        Write-Fail "No answer from $($uri.Host):$($uri.Port) (timed out)" 'In the EC2 console: is the instance Running, is this still its Public IPv4 (it changes after stop/start), and does its security group allow inbound TCP 8080?'
      }
      'refused' {
        if ($uri.Host -match '^(localhost|127\.0\.0\.1|::1)$') {
          Write-Fail "Nothing is running on port $($uri.Port)" 'Start the backend, or use the mock: .\run-frontend.cmd -Mock'
        } else {
          Write-Fail 'The server answered but the API is not running' 'Start it: .\start-flight.cmd -BackendOnly'
        }
      }
      'dns' { Write-Fail "Unknown host name: $($uri.Host)" 'Copy the Public IPv4 address from the EC2 console.' }
      default {
        Write-Fail "Port $($uri.Port) is open but the health check failed: $($_.Exception.Message)" 'Check the address ends with /flightservices, and see ~/app.log on EC2.'
      }
    }
  }

  if ($backendUp) {
    try {
      # Read the raw JSON: Windows PowerShell 5.1 hands a JSON array back as one object.
      $raw = (Invoke-WebRequest "$ApiBase/flights" -UseBasicParsing -TimeoutSec 10).Content
      $flights = ConvertFrom-Json $raw
      Write-Pass "GET /flights returned $(@($flights | ForEach-Object { $_ }).Count) flight(s)"
    } catch {
      Write-Fail "GET /flights failed: $($_.Exception.Message)" 'The database may be down on EC2: sudo systemctl start mariadb'
    }

    try {
      $pre = Invoke-WebRequest "$ApiBase/passengers" -Method Options -UseBasicParsing -TimeoutSec 10 -Headers @{
        Origin = $Origin
        'Access-Control-Request-Method' = 'GET'
        'Access-Control-Request-Headers' = 'authorization'
      }
      $allowOrigin = $pre.Headers['Access-Control-Allow-Origin']
      $allowHeaders = "$($pre.Headers['Access-Control-Allow-Headers'])"
      if (($allowOrigin -eq '*' -or $allowOrigin -eq $Origin) -and $allowHeaders -match '(?i)authorization') {
        Write-Pass "CORS allows $Origin with the Authorization header"
      } else {
        Write-Fail "CORS does not allow $Origin (Allow-Origin: '$allowOrigin')" "On EC2 set CORS_ALLOWED_ORIGINS to include $Origin, or leave it unset (*)."
      }
    } catch {
      Write-Fail "CORS preflight failed: $($_.Exception.Message)" "On EC2 set CORS_ALLOWED_ORIGINS to include $Origin, or leave it unset (*)."
    }
  }

  if ($script:Failed -gt 0) {
    Write-Host "`nThe backend is not ready, so the app would show 'No answer from ...'." -ForegroundColor Red
    Write-Host 'Fix the item(s) above and run this again, or run against the local mock: .\run-frontend.cmd -Mock' -ForegroundColor Yellow
    exit 1
  }

  # --- Frontend -----------------------------------------------------------------------------
  Write-Step 'Starting the frontend'
  if (-not $Mock) {
    Set-Content -Path $EnvFile -Value "VITE_API_BASE=$ApiBase" -Encoding ascii
    Write-Pass ".env.local -> $ApiBase"
  }
  # The API address goes in through the environment too, so -Mock does not rewrite .env.local.
  $env:VITE_API_BASE = $ApiBase
  $vite = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'node_modules\.bin\vite.cmd', '--port', "$Port", '--strictPort' -NoNewWindow -PassThru
  $script:Started += $vite

  if (-not (Wait-Http "$Origin/" 40)) { Write-Fail 'The frontend did not start'; exit 1 }
  Write-Pass "Frontend serving $Origin"

  # Vite inlines import.meta.env into each module; check the page really uses this API.
  try {
    $envModule = (Invoke-WebRequest "$Origin/src/api.ts" -UseBasicParsing -TimeoutSec 10).Content
    if ($envModule.Contains($ApiBase)) { Write-Pass 'Frontend is built with this API address' }
    else { Write-Fail 'Frontend is not using this API address' 'Stop other dev servers and run again.' }
  } catch {
    Write-Fail "Could not read the frontend's config: $($_.Exception.Message)"
  }

  $openUrl = "$Origin/?api=$([uri]::EscapeDataString($ApiBase))"

  if ($SmokeTest) {
    Write-Host ''
    if ($script:Failed -eq 0) { Write-Host 'SMOKE TEST PASSED: frontend and backend are connected.' -ForegroundColor Green; exit 0 }
    Write-Host "SMOKE TEST FAILED: $($script:Failed) check(s) failed." -ForegroundColor Red
    exit 1
  }

  if (-not $NoBrowser) { Start-Process $openUrl }
  Write-Host "`nReady: $openUrl" -ForegroundColor Green
  Write-Host 'Leave this window open while you use the app. Press Ctrl+C to stop.' -ForegroundColor Green
  Wait-Process -Id $vite.Id
} catch {
  Write-Host "`n$($_.Exception.Message)" -ForegroundColor Red
  exit 1
} finally {
  Pop-Location -ErrorAction SilentlyContinue
  Stop-Started
}
