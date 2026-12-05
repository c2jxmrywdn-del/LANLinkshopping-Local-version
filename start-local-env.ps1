# ============================================================
# LANLinkshopping Local Environment Launcher (PowerShell)
#   Called by start.bat / local-launcher bat wrappers (ASCII thin wrappers).
#   Reads .env, verifies RSA-2048 / JWE crypto, starts Docker base
#   services, monitors backend and frontend, prevents duplicate runs.
#   Env vars are passed via process inheritance (safe for & in JDBC URL).
#   Keep this file 100% ASCII: PowerShell 5 reads no-BOM scripts as ANSI.
# ============================================================
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[System.Net.WebRequest]::DefaultWebProxy = New-Object System.Net.WebProxy
Add-Type -AssemblyName System.Net.Http -ErrorAction SilentlyContinue

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

function Say($msg, $color) {
    if ($color) { Write-Host $msg -ForegroundColor $color } else { Write-Host $msg }
}

function New-JweKeyPair {
    $rsa = [System.Security.Cryptography.RSA]::Create(2048)
    $exportPrivate = $rsa.GetType().GetMethod('ExportPkcs8PrivateKey')
    $exportPublic = $rsa.GetType().GetMethod('ExportSubjectPublicKeyInfo')
    if ($exportPrivate -and $exportPublic) {
        try {
            return @{
                PrivateKey = [Convert]::ToBase64String($rsa.ExportPkcs8PrivateKey())
                PublicKey = [Convert]::ToBase64String($rsa.ExportSubjectPublicKeyInfo())
            }
        } finally {
            $rsa.Dispose()
        }
    }
    $rsa.Dispose()

    # Windows PowerShell 5.1 lacks the PKCS#8/SPKI export methods; use OpenSSL
    # from Git for Windows and keep the unencrypted private key only in a temp directory.
    $openssl = Get-Command openssl.exe -ErrorAction SilentlyContinue
    if (-not $openssl) {
        throw 'OpenSSL is required on Windows PowerShell 5.1. Install Git for Windows or configure LANLINK_CRYPTO_JWE_ACTIVE_* in .env.'
    }
    $tempDir = Join-Path ([IO.Path]::GetTempPath()) ("lanlink-jwe-" + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
    $privatePem = Join-Path $tempDir 'private.pem'
    $privateDer = Join-Path $tempDir 'private.der'
    $publicDer = Join-Path $tempDir 'public.der'
    $oldEAP = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $openssl.Source genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out $privatePem 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "OpenSSL RSA generation failed with exit code $LASTEXITCODE" }
        & $openssl.Source pkcs8 -topk8 -nocrypt -in $privatePem -outform DER -out $privateDer 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "OpenSSL PKCS#8 export failed with exit code $LASTEXITCODE" }
        & $openssl.Source pkey -in $privatePem -pubout -outform DER -out $publicDer 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "OpenSSL public-key export failed with exit code $LASTEXITCODE" }
        return @{
            PrivateKey = [Convert]::ToBase64String([IO.File]::ReadAllBytes($privateDer))
            PublicKey = [Convert]::ToBase64String([IO.File]::ReadAllBytes($publicDer))
        }
    } finally {
        $ErrorActionPreference = $oldEAP
        Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Test-GpuMetricsReady($path, $maxAgeSec = 15) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
    $file = Get-Item -LiteralPath $path
    if (([DateTime]::UtcNow - $file.LastWriteTimeUtc).TotalSeconds -gt $maxAgeSec) { return $false }
    $line = (Get-Content -LiteralPath $path -TotalCount 1 -ErrorAction Stop).Trim()
    $parts = @($line -split ',')
    if ($parts.Count -ne 5) { return $false }
    foreach ($part in ($parts[1..4])) {
        $number = 0.0
        if (-not [double]::TryParse($part.Trim(), [ref]$number)) { return $false }
    }
    $total = [double]$parts[1].Trim()
    $used = [double]$parts[2].Trim()
    $free = [double]$parts[3].Trim()
    $util = [double]$parts[4].Trim()
    return ($total -gt 0 -and $used -ge 0 -and $free -ge 0 -and $util -ge 0 -and $util -le 100)
}

function Wait-GpuMetricsReady($path, $timeoutSec = 30, $maxAgeSec = 15) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        if (Test-GpuMetricsReady $path $maxAgeSec) { $watch.Stop(); return $true }
        if ($watch.Elapsed.TotalSeconds -ge $timeoutSec) { break }
        Start-Sleep -Seconds 2
    } while ($true)
    $watch.Stop()
    Say "[!] Fresh GPU metrics were not written to $path within $timeoutSec seconds." 'Red'
    return $false
}

function Test-HttpStatusReady($statusCode) {
    return ($statusCode -ge 200 -and $statusCode -lt 400)
}

function Test-HttpOk($url, $timeoutSec = 2) {
    try {
        $targetUrl = if ($url -match '^http://localhost(?::(\d+))?(.*)$') {
            $port = if ($matches[1]) { ":$($matches[1])" } else { "" }
            "http://127.0.0.1$port$($matches[2])"
        } else {
            $url
        }
        $handler = New-Object System.Net.Http.HttpClientHandler
        $handler.UseProxy = $false
        $client = New-Object System.Net.Http.HttpClient($handler)
        $client.Timeout = [TimeSpan]::FromSeconds($timeoutSec)
        $resp = $client.GetAsync($targetUrl).GetAwaiter().GetResult()
        $code = [int]$resp.StatusCode
        $client.Dispose()
        $handler.Dispose()
        return (Test-HttpStatusReady $code)
    } catch {
        return $false
    }
}

function Check-Service($url, $timeoutSec = 2) {
    if ($url.Contains('localhost')) {
        $v4Url = $url.Replace('localhost', '127.0.0.1')
        if (Test-HttpOk $v4Url $timeoutSec) { return $true }
    }
    return (Test-HttpOk $url $timeoutSec)
}

# Read a URL and return the HTTP status code plus body (used for smoke tests).
function Get-HttpProbe($url, $timeoutSec = 10) {
    $result = @{ Ok = $false; Status = 0; Body = '' }
    try {
        $handler = New-Object System.Net.Http.HttpClientHandler
        $handler.UseProxy = $false
        $client = New-Object System.Net.Http.HttpClient($handler)
        $client.Timeout = [TimeSpan]::FromSeconds($timeoutSec)
        $resp = $client.GetAsync($url).GetAwaiter().GetResult()
        $result.Status = [int]$resp.StatusCode
        $result.Body = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $result.Ok = ($result.Status -ge 200 -and $result.Status -lt 300)
        $client.Dispose()
        $handler.Dispose()
    } catch {
        $result.Body = $_.Exception.Message
    }
    return $result
}

# Smoke test one JSON API: HTTP 200 AND body.code == 200 (project-wide envelope).
function Test-ApiEnvelope($url, $timeoutSec = 15) {
    $probe = Get-HttpProbe $url $timeoutSec
    if (-not $probe.Ok) {
        return @{ Ok = $false; Reason = "HTTP $($probe.Status)"; Body = $probe.Body }
    }
    if ($probe.Body -match '"code"\s*:\s*200') {
        return @{ Ok = $true; Reason = 'HTTP 200 / code 200'; Body = $probe.Body }
    }
    $short = if ($probe.Body.Length -gt 160) { $probe.Body.Substring(0, 160) } else { $probe.Body }
    return @{ Ok = $false; Reason = 'code != 200'; Body = $short }
}

# Print actionable hints for the most common backend startup failures.
function Show-BackendFailureHints($logPath) {
    if (-not (Test-Path $logPath)) { return }
    $text = Get-Content $logPath -Raw -ErrorAction SilentlyContinue
    if (-not $text) { return }
    $patterns = @(
        @{ Match = 'Data too long';        Hint = 'JWE ciphertext exceeds column width: CryptoFieldSchemaInitializer must run before DataInitializer.' },
        @{ Match = 'Unknown column';       Hint = 'Entity has a column the DB lacks: a SchemaInitializer did not run before JPA/MyBatis query.' },
        @{ Match = 'BeanCurrentlyInCreation|ConflictingBeanDefinition'; Hint = 'Spring bean cycle: add @Lazy on the back-reference.' },
        @{ Match = 'FlywayException|Migration'; Hint = 'Flyway failed: check db-migrations version ordering and baseline-version.' },
        @{ Match = 'Access denied for user'; Hint = 'DB credentials wrong: verify MYSQL_ROOT_PASSWORD / SPRING_DATASOURCE_PASSWORD in .env.' },
        @{ Match = 'Communications link failure'; Hint = 'MySQL not reachable: start Docker base services first.' },
        @{ Match = 'Port 8080 was already in use'; Hint = 'Port 8080 busy: stop the other process or the Docker backend container.' }
    )
    foreach ($p in $patterns) {
        if ($text -match $p.Match) {
            Say "    [!] $($p.Hint)" 'Yellow'
        }
    }
}

function Wait-BackendReady($backendProc, $backendOut, $backendErr, $timeoutSec = 90) {
    for ($i = 0; $i -lt $timeoutSec; $i++) {
        Start-Sleep -Seconds 1
        if ($i % 10 -eq 0) { Write-Host -NoNewline "[$i s] " }
        Write-Host -NoNewline '.'

        if ($backendProc.HasExited) {
            Write-Host ''
            Say "[!] Backend process terminated unexpectedly (Exit Code: $($backendProc.ExitCode))." 'Red'
            Say '--- Last lines of cloud\logs\launcher-backend.out.log ---' 'Yellow'
            if (Test-Path $backendOut) {
                Get-Content $backendOut -Tail 20 | ForEach-Object { Write-Host $_ }
            }
            Say '--- Last lines of cloud\logs\launcher-backend.err.log ---' 'Yellow'
            if (Test-Path $backendErr) {
                Get-Content $backendErr -Tail 15 | ForEach-Object { Write-Host $_ }
            }
            Show-BackendFailureHints $backendOut
            Show-BackendFailureHints $backendErr
            throw "Backend exited with code $($backendProc.ExitCode)"
        }

        if (Check-Service 'http://127.0.0.1:8080/api/actuator/health/readiness') {
            Write-Host ''
            Say '[i] Backend initialized successfully!' 'Green'
            return $true
        }
    }
    Write-Host ''
    Say "[!] Backend did not become ready within $timeoutSec seconds." 'Red'
    Show-BackendFailureHints $backendOut
    Show-BackendFailureHints $backendErr
    throw 'Backend readiness check timed out'
}

Say '===================================================='
Say '  LANLinkshopping - Local Development Launcher'
Say '  (RSA-2048 Crypto Baseline + Preload Engine Ready)'
Say '===================================================='
Say ''

# ---------- 0. Ensure Logs Directory Exists ----------
$logsDir = Join-Path $root 'cloud\logs'
if (-not (Test-Path $logsDir)) {
    New-Item -ItemType Directory -Path $logsDir -Force | Out-Null
}

# ---------- 1. Load .env and Auto-Provision Dev Keys ----------
$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) {
    Say '[!] .env not found. Copy .env.example to .env and fill in configuration.' 'Red'
    exit 1
}

$vars = @{}
Get-Content $envFile -Encoding UTF8 | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#')) {
        $i = $line.IndexOf('=')
        if ($i -gt 0) {
            $k = $line.Substring(0, $i).Trim()
            $v = $line.Substring($i + 1).Trim()
            $vars[$k] = $v
            [Environment]::SetEnvironmentVariable($k, $v, 'Process')
        }
    }
}

# Check if MySQL password is set; fallback to MYSQL_ROOT_PASSWORD if needed
if (-not $env:SPRING_DATASOURCE_PASSWORD) {
    if ($env:MYSQL_ROOT_PASSWORD) {
        $env:SPRING_DATASOURCE_PASSWORD = $env:MYSQL_ROOT_PASSWORD
        [Environment]::SetEnvironmentVariable('SPRING_DATASOURCE_PASSWORD', $env:MYSQL_ROOT_PASSWORD, 'Process')
    } else {
        Say '[!] SPRING_DATASOURCE_PASSWORD is not set in .env' 'Red'
        exit 1
    }
}

# Remap container hostnames to loopback for local host execution
if ($env:REDIS_HOST -eq 'redis') {
    $env:REDIS_HOST = '127.0.0.1'
    [Environment]::SetEnvironmentVariable('REDIS_HOST', '127.0.0.1', 'Process')
    Say '[i] Remapped REDIS_HOST from container alias "redis" to 127.0.0.1 for local host.' 'Cyan'
}
if ($env:AI_GATEWAY_BASE_URL -and $env:AI_GATEWAY_BASE_URL -match 'lanlink-ai-gateway') {
    $env:AI_GATEWAY_BASE_URL = $env:AI_GATEWAY_BASE_URL.Replace('lanlink-ai-gateway', '127.0.0.1')
    [Environment]::SetEnvironmentVariable('AI_GATEWAY_BASE_URL', $env:AI_GATEWAY_BASE_URL, 'Process')
    Say '[i] Remapped AI_GATEWAY_BASE_URL to 127.0.0.1 for local host.' 'Cyan'
}
Say '[i] .env loaded successfully.'

# RSA-2048 / JWE Security Baseline Auto-Provisioning for Dev
if (-not $env:LANLINK_CRYPTO_JWE_ACTIVE_PRIVATE_KEY -or -not $env:LANLINK_CRYPTO_JWE_ACTIVE_PUBLIC_KEY) {
    try {
        $keyPair = New-JweKeyPair
        $privBase64 = $keyPair.PrivateKey
        $pubBase64 = $keyPair.PublicKey
        $devKid = "dev-rsa2048-$([Guid]::NewGuid().ToString('N').Substring(0, 8))"

        [Environment]::SetEnvironmentVariable('LANLINK_CRYPTO_JWE_ACTIVE_KID', $devKid, 'Process')
        [Environment]::SetEnvironmentVariable('LANLINK_CRYPTO_JWE_ACTIVE_PRIVATE_KEY', $privBase64, 'Process')
        [Environment]::SetEnvironmentVariable('LANLINK_CRYPTO_JWE_ACTIVE_PUBLIC_KEY', $pubBase64, 'Process')
        [Environment]::SetEnvironmentVariable('LANLINK_CRYPTO_MIN_RSA_BITS', '2048', 'Process')
        [Environment]::SetEnvironmentVariable('LANLINK_CRYPTO_JWE_ENABLED', 'true', 'Process')

        Say '[i] Auto-generated RSA-2048 keypair for local session (JWE RSA-OAEP-256 enabled).' 'Cyan'
    } catch {
        Say "[!] RSA-2048 JWE key generation failed: $($_.Exception.Message)" 'Red'
        Say '    Configure LANLINK_CRYPTO_JWE_ACTIVE_* in .env; the launcher will not silently downgrade encryption.' 'Red'
        exit 1
    }
} else {
    Say '[i] Using configured RSA-2048 JWE cryptographic keys from .env.' 'Green'
}

# Auto-provision proxy secret for local Vite proxy if missing
if (-not $env:SUPPORT_PROXY_SECRET) {
    $genSecret = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    [Environment]::SetEnvironmentVariable('SUPPORT_PROXY_SECRET', $genSecret, 'Process')
    Say '[i] Auto-generated local SUPPORT_PROXY_SECRET for session.' 'Cyan'
}

# ---------- 2. Docker Base Services ----------
Say ''
Say '[1/4] Starting Docker base services ...'
$composeFile = Join-Path $root 'docker-compose.yml'
$aiComposeFile = Join-Path $root 'ai-gateway\docker-compose.yml'
$oldEAP = $ErrorActionPreference
$ErrorActionPreference = 'Continue'

function Invoke-ComposeChecked($arguments) {
    & docker @arguments 2>&1 | ForEach-Object { Write-Host $_ }
    if ($LASTEXITCODE -ne 0) {
        throw "docker $($arguments -join ' ') failed with exit code $LASTEXITCODE"
    }
}

function Get-ComposeServiceState($file, $service, $projectDirectory = $null, [switch]$Completed, $projectName = 'shopping') {
    $composeArgs = @('compose', '--env-file', $envFile, '--project-name', $projectName, '-f', $file)
    if ($projectDirectory) { $composeArgs += @('--project-directory', $projectDirectory) }
    $psFlag = if ($Completed) { '-aq' } else { '-q' }
    $id = & docker @composeArgs ps $psFlag $service 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $id) { return '' }
    $state = & docker inspect --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}|{{.State.ExitCode}}' $id 2>$null
    if ($LASTEXITCODE -ne 0) { return '' }
    return $state
}

function Test-ComposeServiceReady($file, $service, $projectDirectory = $null, [switch]$Completed, $projectName = 'shopping') {
    $state = Get-ComposeServiceState $file $service $projectDirectory -Completed:$Completed -projectName $projectName
    if (-not $state) { return $false }
    if ($Completed) { return ($state -eq 'exited|none|0') }
    return ($state -like 'running|healthy|*' -or $state -like 'running|none|*')
}

function Wait-ComposeServiceReady($file, $service, $projectDirectory = $null, [switch]$Completed, $timeoutSec = 300, $projectName = 'shopping') {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        $state = Get-ComposeServiceState $file $service $projectDirectory -Completed:$Completed -projectName $projectName
        if ($Completed -and $state -eq 'exited|none|0') {
            $watch.Stop()
            return $true
        }
        if (-not $Completed -and ($state -like 'running|healthy|*' -or $state -like 'running|none|*')) {
            $watch.Stop()
            return $true
        }
        if ($state -like 'exited|*') {
            $watch.Stop()
            Say "[!] $service exited unexpectedly (state: $state)." 'Red'
            return $false
        }
        if ($watch.Elapsed.TotalSeconds -ge $timeoutSec) { break }
        Start-Sleep -Seconds 2
    } while ($true)
    $watch.Stop()
    Say "[!] Timed out waiting for $service after $timeoutSec seconds." 'Red'
    return $false
}

function Stop-ComposeServiceForHostPort($file, $envFile, $service, $projectName, $expectedWorkDir) {
    $id = & docker compose --env-file $envFile --project-name $projectName -f $file ps -q $service 2>$null
    if ($LASTEXITCODE -ne 0) { throw "Could not query Docker $service container" }
    if (-not $id) { return }
    $labels = & docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.project.working_dir"}}' $id 2>$null
    if ($LASTEXITCODE -ne 0) { throw "Could not verify Docker $service container ownership" }
    $parts = $labels -split '\|', 2
    $actualProject = if ($parts.Count -gt 0) { $parts[0] } else { '' }
    $actualWorkDir = if ($parts.Count -gt 1) { $parts[1].TrimEnd('\', '/') } else { '' }
    $normalizedExpected = $expectedWorkDir.TrimEnd('\', '/')
    if ($actualProject -cne $projectName -or $actualWorkDir -ine $normalizedExpected) {
        throw "Refusing to stop Docker $service container from another project or checkout ($actualProject | $actualWorkDir)"
    }
    Say "[i] Stopping owned Docker $service container to free its host port..." 'Yellow'
    & docker stop $id 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not stop Docker $service container" }
}

function Stop-OwnedBackendProcess($port, $jarPath) {
    $connections = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
    $processIds = @($connections | Select-Object -ExpandProperty OwningProcess -Unique)
    foreach ($processId in $processIds) {
        $process = Get-CimInstance -ClassName 'Win32_Process' -Filter "ProcessId = $processId" -ErrorAction SilentlyContinue
        if (-not $process -or [string]::IsNullOrEmpty($process.CommandLine) -or
            $process.CommandLine.IndexOf($jarPath, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
            throw "Refusing to stop unrelated process $processId on port $port"
        }
    }
    foreach ($processId in $processIds) {
        Stop-Process -Id $processId -Force -ErrorAction Stop
    }
}

$aiProjectDir = Join-Path $root 'ai-gateway'
try {
    # Create the root project network before the child compose joins it as an external network.
    Invoke-ComposeChecked -arguments @('compose', '--env-file', $envFile, '--project-name', 'shopping', '-f', $composeFile, 'up', '-d',
        'mysql', 'redis', 'minio', 'rabbitmq', 'mailpit', 'support-learning-sandbox', 'minio-init')
    foreach ($service in @('mysql', 'redis', 'minio', 'rabbitmq', 'mailpit', 'support-learning-sandbox')) {
        if (-not (Wait-ComposeServiceReady $composeFile $service)) { throw "$service is not ready" }
    }
    if (-not (Wait-ComposeServiceReady $composeFile 'minio-init' -Completed)) { throw 'minio-init failed' }

    # Use the real child directory so gpu-metrics and the root gateway share /metrics.
    Invoke-ComposeChecked -arguments @('compose', '--env-file', $envFile, '--project-name', 'ai-gateway', '--project-directory', $aiProjectDir,
        '-f', $aiComposeFile, 'up', '-d', 'ollama', 'gpu-metrics')
    foreach ($service in @('ollama', 'gpu-metrics')) {
        if (-not (Wait-ComposeServiceReady $aiComposeFile $service $aiProjectDir -projectName 'ai-gateway')) { throw "$service is not ready" }
    }
    $gpuMetricsFile = Join-Path $aiProjectDir 'metrics\gpu.txt'
    if (-not (Wait-GpuMetricsReady $gpuMetricsFile 30)) { throw 'gpu-metrics did not produce fresh valid metrics' }
    Invoke-ComposeChecked -arguments @('compose', '--env-file', $envFile, '--project-name', 'ai-gateway', '--project-directory', $aiProjectDir,
        '-f', $aiComposeFile, 'up', '-d', 'model-warmup')
    if (-not (Wait-ComposeServiceReady $aiComposeFile 'model-warmup' $aiProjectDir -Completed -timeoutSec 600 -projectName 'ai-gateway')) {
        throw 'model-warmup failed'
    }

    Invoke-ComposeChecked -arguments @('compose', '--env-file', $envFile, '--project-name', 'shopping', '-f', $composeFile, 'up', '-d', 'ai-gateway', 'llama-cpp')
    if (-not (Wait-ComposeServiceReady $composeFile 'llama-model-init' -Completed -timeoutSec 900)) {
        throw 'llama-model-init failed'
    }
    foreach ($service in @('ai-gateway', 'llama-cpp')) {
        if (-not (Wait-ComposeServiceReady $composeFile $service -timeoutSec 360)) { throw "$service is not ready" }
    }

    # Free ports for the host-run backend/frontend without stopping their dependencies.
    foreach ($service in @('backend', 'frontend')) {
        Stop-ComposeServiceForHostPort $composeFile $envFile $service 'shopping' $root
    }
} catch {
    Say "[!] $($_.Exception.Message)" 'Red'
    $ErrorActionPreference = $oldEAP
    exit 1
}
$ErrorActionPreference = $oldEAP
Say '[i] Docker base services are ready.' 'Green'

# ---------- 3. Backend Health Probe or Launch ----------
Say ''
Say '[2/4] Checking backend status -> http://127.0.0.1:8080/api'
$backendAlreadyUp = Check-Service 'http://127.0.0.1:8080/api/actuator/health/readiness'

$backendDir = Join-Path $root 'backend'
$jar = Join-Path $backendDir 'target\lanlink-shopping.jar'

$needsRebuild = $false
if (-not (Test-Path $jar)) {
    $needsRebuild = $true
} else {
    # Check if any Java source file is newer than the built jar
    $jarTime = (Get-Item $jar).LastWriteTime
    $newerSrc = Get-ChildItem -Path (Join-Path $backendDir 'src\main\java') -Recurse -Filter *.java |
        Where-Object { $_.LastWriteTime -gt $jarTime } | Select-Object -First 1
    if ($newerSrc) {
        Say "[i] Detected updated source code ($($newerSrc.Name)). Recompiling backend jar..." 'Cyan'
        $needsRebuild = $true
    }
}

if ($backendAlreadyUp -and -not $needsRebuild) {
    Say '[i] Backend service is ALREADY running and healthy (UP). Skipping duplicate launch.' 'Green'
} else {
    if ($needsRebuild) {
        Say '[i] Compiling backend via Maven (skip tests for rapid launch) ...'
        $mvnExit = Start-Process cmd -ArgumentList '/c', 'mvn -f backend\pom.xml package -DskipTests' -WorkingDirectory $root -Wait -PassThru
        if ($mvnExit.ExitCode -ne 0) {
            Say '[!] Backend Maven build failed. Check compilation errors above.' 'Red'
            exit 1
        }
    }

    # If backend was already up but needs rebuild, stop the existing local process first
    if ($backendAlreadyUp) {
        Say '[i] Stopping older backend process on port 8080 to reload freshly compiled jar...' 'Yellow'
        Stop-OwnedBackendProcess 8080 $jar
        Start-Sleep -Seconds 1
    }

    Say '[i] Launching backend: lanlink-shopping.jar (dev profile)...'
    $backendOut = Join-Path $logsDir 'launcher-backend.out.log'
    $backendErr = Join-Path $logsDir 'launcher-backend.err.log'

    "" | Set-Content $backendOut -Force
    "" | Set-Content $backendErr -Force

    $backendProc = Start-Process java -ArgumentList @('-Dfile.encoding=UTF-8', '-jar', $jar, '--spring.profiles.active=dev') `
        -WorkingDirectory $backendDir `
        -RedirectStandardOutput $backendOut `
        -RedirectStandardError  $backendErr `
        -PassThru

    Say '[i] Waiting for backend readiness (polling /actuator/health/readiness) ...'
    # Flyway + schema initializers + AI KB bootstrap can exceed 40s on cold start.
    Wait-BackendReady $backendProc $backendOut $backendErr 90
}

# ---------- 4. Frontend Health Probe or Launch ----------
Say ''
Say '[3/4] Checking frontend dev server -> http://127.0.0.1:5173'
$frontendAlreadyUp = Check-Service 'http://127.0.0.1:5173'

if ($frontendAlreadyUp) {
    Say '[i] Frontend dev server is ALREADY running and healthy (UP).' 'Green'
} else {
    $frontendDir = Join-Path $root 'frontend'
    if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) {
        Say '[i] frontend/node_modules missing, running npm install (first run is slow) ...' 'Yellow'
        Start-Process cmd -ArgumentList '/k', 'title LANLink Frontend Dev Server && npm install --no-audit --no-fund && npm run dev' -WorkingDirectory $frontendDir
    } else {
        Say '[i] Launching Vite dev server in dedicated window ...' 'Cyan'
        Start-Process cmd -ArgumentList '/k', 'title LANLink Frontend Dev Server && npm run dev' -WorkingDirectory $frontendDir
    }

    Say '[i] Waiting for frontend dev server to initialize (polling http://127.0.0.1:5173) ...'
    $frontendReady = $false
    for ($i = 0; $i -lt 25; $i++) {
        Start-Sleep -Seconds 1
        Write-Host -NoNewline '.'
        if (Check-Service 'http://127.0.0.1:5173') {
            $frontendReady = $true
            break
        }
    }
    Write-Host ''
    if ($frontendReady) {
        Say '[i] Frontend dev server initialized successfully!' 'Green'
    } else {
        Say '[w] Frontend server is taking longer than expected to start.' 'Yellow'
        Say '    Check the "LANLink Frontend Dev Server" terminal window for logs.' 'Yellow'
    }
}

# Automatically open default browser to frontend
if (Check-Service 'http://127.0.0.1:5173') {
    Say '[i] Opening browser to http://127.0.0.1:5173 ...' 'Cyan'
    try {
        Start-Process 'http://127.0.0.1:5173'
    } catch {
        Say '[w] Could not automatically open browser. Please navigate to http://127.0.0.1:5173 manually.' 'Yellow'
    }
}

# ---------- 5. Health Check & Diagnostic Summary ----------
Say ''
Say '[4/4] System Diagnostic Summary:'

$bStatus = if (Check-Service 'http://127.0.0.1:8080/api/actuator/health/liveness') { 'UP (200 OK)' } else { 'STARTING (see cloud\logs\launcher-backend.out.log)' }
Say "   Backend API      http://127.0.0.1:8080/api          -> $bStatus" $(if ($bStatus.StartsWith('UP')) { 'Green' } else { 'Yellow' })

$fStatus = if (Check-Service 'http://127.0.0.1:5173') { 'UP (200 OK)' } else { 'STARTING (check frontend terminal)' }
Say "   Frontend Web     http://127.0.0.1:5173              -> $fStatus" $(if ($fStatus.StartsWith('UP')) { 'Green' } else { 'Yellow' })

# ---------- 5.1 API Smoke Tests (catch "service abnormal" toasts before users do) ----------
if (Check-Service 'http://127.0.0.1:8080/api/actuator/health/liveness') {
    Say ''
    Say '   API smoke tests:'
    $smokeTargets = @(
        @{ Name = 'Home industries';  Url = 'http://127.0.0.1:8080/api/home/industries' },
        @{ Name = 'Home hot products'; Url = 'http://127.0.0.1:8080/api/home/hot?limit=8' },
        @{ Name = 'Campaign list';    Url = 'http://127.0.0.1:8080/api/campaign/list?tab=promo' },
        @{ Name = 'Daily news';       Url = 'http://127.0.0.1:8080/api/price-monitor/news/daily?limit=6' }
    )
    $smokeFailed = @()
    foreach ($t in $smokeTargets) {
        $r = Test-ApiEnvelope $t.Url 20
        if ($r.Ok) {
            Say ("     {0,-20} OK   ({1})" -f $t.Name, $r.Reason) 'Green'
        } else {
            Say ("     {0,-20} FAIL ({1})" -f $t.Name, $r.Reason) 'Red'
            Say ("       {0}" -f $r.Body) 'DarkGray'
            $smokeFailed += $t.Name
        }
    }
    if ($smokeFailed.Count -gt 0) {
        Say "   [!] $($smokeFailed.Count) API(s) failed. The frontend will show 'service abnormal' toasts for these." 'Yellow'
        Say '       Check: docker compose -f docker-compose.yml logs --since 10m backend | Select-String ERROR' 'Yellow'
    }

    # AI inference must run on the RTX 4070 (llama.cpp), never silently on CPU.
    $aiKey = $env:AI_GATEWAY_API_KEY
    if ($aiKey) {
        $body = '{"model":"qwen2.5-7b","messages":[{"role":"user","content":"ping"}],"max_tokens":4,"use_kb":false}'
        try {
            $handler = New-Object System.Net.Http.HttpClientHandler
            $handler.UseProxy = $false
            $client = New-Object System.Net.Http.HttpClient($handler)
            $client.Timeout = [TimeSpan]::FromSeconds(120)
            $client.DefaultRequestHeaders.Add('Authorization', "Bearer $aiKey")
            $content = New-Object System.Net.Http.StringContent($body, [System.Text.Encoding]::UTF8, 'application/json')
            $resp = $client.PostAsync('http://127.0.0.1:8090/v1/chat/completions', $content).GetAwaiter().GetResult()
            $payload = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            $client.Dispose(); $handler.Dispose()
            if ($payload -match '"backend"\s*:\s*"llamacpp') {
                Say '     AI inference         OK   (llamacpp -> RTX 4070)' 'Green'
            } elseif ($payload -match '"backend"\s*:\s*"ollama') {
                Say '     AI inference         WARN (running on CPU/Ollama, expected 4070)' 'Yellow'
            } else {
                Say '     AI inference         WARN (gateway reachable but backend label unknown)' 'Yellow'
            }
        } catch {
            Say "     AI inference         FAIL ($($_.Exception.Message))" 'Yellow'
            Say '       Is the gateway up? docker compose -f docker-compose.yml logs --since 10m ai-gateway' 'Yellow'
        }
    }
}

Say '   Mailpit Inbox    http://127.0.0.1:8081              (SMTP: 1025)'
Say '   Sandbox Gateway  http://127.0.0.1:18080/health'
Say '   Crypto Standard  RSA-2048 + JWE (RSA-OAEP-256 / A256GCM)' 'Green'
Say '   Preload Pipeline L1 LRU + L2 IndexedDB + In-Flight Deduplication' 'Green'
Say ''
Say '   Demo Accounts (Password: 123456):'
Say '     Admin      13800000000'
Say '     Buyer      13900000001'
Say '     Merchant   13700000002'
Say ''
Say '   Logs:'
Say '     Backend stdout : cloud\logs\launcher-backend.out.log'
Say '     Backend stderr : cloud\logs\launcher-backend.err.log'
Say ''
Say '   To stop Docker: docker compose -f docker-compose.yml stop'
Say '   Then stop models: docker compose --project-directory ai-gateway -f ai-gateway/docker-compose.yml stop'
Say '===================================================='
