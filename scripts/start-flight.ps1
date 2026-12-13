<#
.SYNOPSIS
  Starts the whole flight app: the Spring Boot API on EC2 and this frontend.

.DESCRIPTION
  1. Connects to EC2 over SSH, starts MariaDB, restarts flightservices.jar in the
     background and waits until /actuator/health answers UP.
  2. Checks the API can be reached from this PC (port 8080 in the security group).
  3. Saves the API address to .env.local and starts the Vite dev server, opening
     the browser already pointed at that API.

  The EC2 address is remembered in .env.local, so after the first run you only
  pass -Ip when the instance's public IPv4 address changes (after stop/start).

.EXAMPLE
  .\scripts\start-flight.ps1                    # use the remembered address
.EXAMPLE
  .\scripts\start-flight.ps1 -Ip 13.48.192.0    # new address after an EC2 restart
.EXAMPLE
  .\scripts\start-flight.ps1 -FrontendOnly      # API already running
.EXAMPLE
  .\scripts\start-flight.ps1 -Stop              # stop the API on EC2
#>
[CmdletBinding()]
param(
  # EC2 public IPv4 address or DNS name. Default: the one in .env.local.
  [string]$Ip,
  [string]$Key = "$env:USERPROFILE\.ssh\AWSKeys.pem",
  [string]$User = 'ec2-user',
  [int]$FrontendPort = 5176,
  [switch]$BackendOnly,
  [switch]$FrontendOnly,
  [switch]$Stop
)

$ErrorActionPreference = 'Stop'
$ProjectDir = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $ProjectDir '.env.local'

function Write-Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "    $Text" -ForegroundColor Green }
function Stop-WithError([string]$Text) { Write-Host "`n$Text" -ForegroundColor Red; exit 1 }

# --- Which EC2 address? -------------------------------------------------------
if (-not $Ip -and (Test-Path $EnvFile)) {
  $line = Get-Content $EnvFile | Where-Object { $_ -match '^\s*VITE_API_BASE\s*=' } | Select-Object -First 1
  if ($line -match '^\s*VITE_API_BASE\s*=\s*https?://([^:/]+)') { $Ip = $Matches[1] }
}
if (-not $Ip) {
  $Ip = Read-Host 'EC2 Public IPv4 address (EC2 console > Instances > your instance)'
}
$Ip = $Ip.Trim()
if (-not $Ip) { Stop-WithError 'No EC2 address given.' }
$ApiBase = "http://${Ip}:8080/flightservices"
$Target = "$User@$Ip"
Write-Host "EC2 instance: $Target" -ForegroundColor Yellow
Write-Host "API base:     $ApiBase" -ForegroundColor Yellow

# Runs a bash script on EC2. The script goes over stdin, which avoids
# PowerShell-to-ssh quoting problems; CRs are stripped so bash doesn't choke.
function Invoke-Remote([string]$Script) {
  if (-not (Test-Path $Key)) { Stop-WithError "SSH key not found: $Key" }
  # Out-Host shows ssh's output on screen; otherwise it would become this function's return value.
  ($Script -replace "`r", '') | ssh -i $Key -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new $Target 'bash -s' | Out-Host
  return $LASTEXITCODE
}

# --- Stop -----------------------------------------------------------------------
if ($Stop) {
  Write-Step 'Stopping flightservices on EC2'
  # Stops the Docker container (deployed by CI/CD) and/or the plain jar, whichever is running.
  # [s] keeps pkill from matching (and killing) this very bash command.
  $code = Invoke-Remote @'
stopped=no
if command -v docker >/dev/null && sudo docker ps -q -f name=^flightservices$ | grep -q .; then
  sudo docker stop flightservices >/dev/null && echo "    container stopped" && stopped=yes
fi
pkill -f "java -jar flightservice[s].jar" && echo "    jar stopped" && stopped=yes
[ "$stopped" = yes ] || echo "    it was not running"
'@
  exit $code
}

# --- Backend on EC2 --------------------------------------------------------------
if (-not $FrontendOnly) {
  Write-Step 'Starting MariaDB and the API on EC2 (takes about 20 seconds)'
  $remote = @'
set -e
cd ~
sudo systemctl start mariadb
echo "    MariaDB: $(systemctl is-active mariadb)"
if [ ! -f application-local.properties ]; then
  echo "    application-local.properties is missing on EC2 (DB password and JWT_SECRET)." >&2
  exit 2
fi
# Once CI/CD has deployed the Docker container, restart that; otherwise run the plain jar.
if command -v docker >/dev/null && sudo docker container inspect flightservices >/dev/null 2>&1; then
  MODE=container
  # [s] keeps pkill from matching (and killing) this very bash command.
  pkill -f "java -jar flightservice[s].jar" && sleep 2 || true
  sudo docker restart flightservices >/dev/null
  echo "    Running: Docker container $(sudo docker inspect --format '{{.Config.Image}}' flightservices)"
else
  MODE=jar
  pkill -f "java -jar flightservice[s].jar" && sleep 2 || true
  nohup java -jar flightservices.jar > app.log 2>&1 < /dev/null &
  echo "    Running: flightservices.jar"
fi
for i in $(seq 1 90); do
  if curl -fs http://localhost:8080/flightservices/actuator/health > /dev/null 2>&1; then
    echo "    API: UP after ${i}s"
    exit 0
  fi
  sleep 1
done
echo "    API did not come up in 90s. Last log lines:" >&2
if [ "$MODE" = container ]; then sudo docker logs --tail 25 flightservices >&2; else tail -n 25 app.log >&2; fi
exit 3
'@
  $code = Invoke-Remote $remote
  if ($code -eq 255) {
    Stop-WithError "Could not SSH to $Target. Is the instance running, and is $Ip its current Public IPv4? Run again with -Ip <new address>."
  }
  if ($code -ne 0) { Stop-WithError 'The API did not start on EC2 (see the output above).' }

  Write-Step 'Checking the API from this PC'
  try {
    $health = Invoke-RestMethod "$ApiBase/actuator/health" -TimeoutSec 10
    Write-Ok "Reachable: status $($health.status)"
  } catch {
    Stop-WithError "EC2 says UP, but this PC can't reach $ApiBase. Allow inbound TCP 8080 in the instance's security group."
  }
}

if ($BackendOnly) { Write-Host "`nDone. API: $ApiBase" -ForegroundColor Green; exit 0 }

# --- Frontend ----------------------------------------------------------------------
# run-frontend.ps1 checks the backend and CORS, starts Vite, checks the page uses
# this API and opens the browser. Ctrl+C there stops the frontend; the API keeps running on EC2.
& (Join-Path $PSScriptRoot 'run-frontend.ps1') -Api $ApiBase -Port $FrontendPort
exit $LASTEXITCODE
