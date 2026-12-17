# -Production: build the frontend and serve the fast production version. Without it, run the dev server.
param([switch]$Production)

$ErrorActionPreference = 'Stop'

# Returns the `next dev` or `next start` process of this project that owns the port, if any.
function Get-LmsFrontend {
    param([int]$Port, [string]$Frontend)

    $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    $id = if ($listener) { $listener.OwningProcess }
    while ($id) {
        $current = Get-CimInstance Win32_Process -Filter "ProcessId = $id"
        if (-not $current -or $current.Name -ne 'node.exe') { return }
        if ($current.CommandLine -like "*$Frontend\node_modules\*" -and
            $current.CommandLine -match 'next\\dist\\bin\\next"?\s+(dev|start)\b') {
            return [pscustomobject]@{ Id = $current.ProcessId; Mode = $Matches[1] }
        }
        $id = $current.ParentProcessId
    }
}

function Start-LmsServer {
    param(
        [string]$Name,
        [int]$Port,
        [string]$Url,
        [string]$FilePath,
        [string[]]$Arguments,
        [string]$WorkingDirectory,
        [string]$LogDirectory
    )

    $process = $null
    $logHint = "Check the service already listening on port $Port."
    if (-not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) {
        $stdout = Join-Path $LogDirectory "$Name.log"
        $stderr = Join-Path $LogDirectory "$Name-error.log"
        $logHint = "See $stdout and $stderr."
        Write-Host "Starting $Name..."
        $process = Start-Process -FilePath $FilePath -ArgumentList $Arguments `
            -WorkingDirectory $WorkingDirectory -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    }

    $deadline = (Get-Date).AddSeconds(90)
    do {
        if ($process -and $process.HasExited) {
            throw "$Name exited with code $($process.ExitCode). $logHint"
        }
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
            if ($response.StatusCode -eq 200) {
                Write-Host "$Name is ready."
                return
            }
        } catch {
            # The listener or its dependencies may still be starting.
        }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)

    throw "$Name did not become ready at $Url. $logHint"
}

$backend = Join-Path $PSScriptRoot 'backend'
$frontend = Join-Path $PSScriptRoot 'frontend'
$python = Join-Path $PSScriptRoot '.venv-314\Scripts\python.exe'
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue

if (-not $npm -or -not (Test-Path (Join-Path $frontend 'node_modules\next\package.json'))) {
    throw 'Install Node.js and run npm --prefix frontend ci from the project root.'
}
if (-not (Test-Path $python) -or -not (Test-Path (Join-Path $backend '.env'))) {
    throw 'Set up the Python 3.14 virtual environment (.venv-314) and backend/.env using README.md.'
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Install Docker Desktop to run the local MySQL database.'
}

$dockerVersion = docker info --format '{{.ServerVersion}}' 2>$null
if ($LASTEXITCODE -ne 0 -or -not $dockerVersion) {
    Write-Host 'Starting Docker Desktop...'
    docker desktop start --timeout 120
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker Desktop could not start. Check Docker Desktop and run this script again.'
    }
}

Write-Host 'Waiting for MySQL...'
Push-Location $backend
try {
    docker compose up -d --wait --wait-timeout 120 mysql
    if ($LASTEXITCODE -ne 0) {
        throw 'MySQL did not become healthy. Run docker compose logs mysql from backend to see why.'
    }
} finally {
    Pop-Location
}

$logDirectory = Join-Path ([System.IO.Path]::GetTempPath()) 'vision-education-lms'
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null

Start-LmsServer -Name backend -Port 8000 -Url 'http://127.0.0.1:8000/health/ready' `
    -FilePath $python -Arguments @('-m', 'uvicorn', 'app.main:app', '--reload', '--host', '127.0.0.1', '--port', '8000') `
    -WorkingDirectory $backend -LogDirectory $logDirectory

$sweeper = Get-CimInstance Win32_Process -Filter "Name = 'python.exe'" | Where-Object {
    $_.CommandLine -like "*$python*" -and $_.CommandLine -match ' -m scripts\.sweep_attempts --loop 30(?:\s|$)'
}
if (-not $sweeper) {
    Write-Host 'Starting exam deadline sweeper...'
    Start-Process -FilePath $python -ArgumentList @('-X', 'utf8', '-m', 'scripts.sweep_attempts', '--loop', '30') `
        -WorkingDirectory $backend -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logDirectory 'exam-sweeper.log') `
        -RedirectStandardError (Join-Path $logDirectory 'exam-sweeper-error.log')
}

$frontendPort = 5173
$mode = if ($Production) { 'start' } else { 'dev' }
if ($Production) {
    # Build before stopping anything, so a failed build leaves the current frontend running.
    Write-Host 'Building frontend...'
    & $npm.Source --prefix $frontend run build
    if ($LASTEXITCODE -ne 0) {
        throw 'Frontend build failed. The running frontend was left unchanged.'
    }
}
$running = Get-LmsFrontend -Port $frontendPort -Frontend $frontend
if ($running -and ($Production -or $running.Mode -ne $mode)) {
    Write-Host "Stopping the current frontend (next $($running.Mode))..."
    taskkill /PID $running.Id /T /F | Out-Null
    $deadline = (Get-Date).AddSeconds(15)
    while ((Get-NetTCPConnection -LocalPort $frontendPort -State Listen -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 300
    }
}
if ($Production -and (Get-NetTCPConnection -LocalPort $frontendPort -State Listen -ErrorAction SilentlyContinue)) {
    throw "Port $frontendPort is still in use by another program. Close it and run this script again."
}

Start-LmsServer -Name frontend -Port $frontendPort -Url "http://localhost:$frontendPort/login" `
    -FilePath $env:ComSpec -Arguments @('/d', '/c', "npm.cmd run $mode") `
    -WorkingDirectory $frontend -LogDirectory $logDirectory

Write-Host "LMS is ready at http://localhost:$frontendPort/login ($(if ($Production) { 'production' } else { 'dev' }))"
Write-Host "Logs for services started by this script: $logDirectory"
