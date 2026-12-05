$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$repoRoot = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
$scriptPath = Join-Path $repoRoot 'start-local-env.ps1'
$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -gt 0) { throw ($parseErrors -join "`n") }

$functionNames = @('New-JweKeyPair', 'Invoke-ComposeChecked', 'Get-ComposeServiceState', 'Test-ComposeServiceReady', 'Wait-ComposeServiceReady', 'Stop-ComposeServiceForHostPort', 'Stop-OwnedBackendProcess', 'Test-GpuMetricsReady', 'Wait-GpuMetricsReady', 'Test-HttpStatusReady', 'Wait-BackendReady')
$definitions = $ast.FindAll({
    param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $functionNames -contains $node.Name
}, $false)
foreach ($definition in $definitions) { Invoke-Expression $definition.Extent.Text }

function Assert-Equal($actual, $expected, $message) {
    if ($actual -cne $expected) { throw "$message (expected: $expected; actual: $actual)" }
}

function Assert-Throws($action, $message) {
    $threw = $false
    try { & $action } catch { $threw = $true }
    if (-not $threw) { throw $message }
}

$openssl = Get-Command openssl.exe -ErrorAction SilentlyContinue
if (-not $openssl) { throw 'OpenSSL is required to validate generated JWE keys' }
$keyPair = New-JweKeyPair
if (-not $keyPair.PrivateKey -or -not $keyPair.PublicKey) { throw 'Generated JWE key pair is incomplete' }
$privateDer = [Convert]::FromBase64String($keyPair.PrivateKey)
$publicDer = [Convert]::FromBase64String($keyPair.PublicKey)
$keyTemp = Join-Path ([IO.Path]::GetTempPath()) ("lanlink-jwe-test-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $keyTemp | Out-Null
try {
    $privatePath = Join-Path $keyTemp 'private.der'
    $publicPath = Join-Path $keyTemp 'public.der'
    [IO.File]::WriteAllBytes($privatePath, $privateDer)
    [IO.File]::WriteAllBytes($publicPath, $publicDer)
    $privateCheck = & $openssl.Source pkey -inform DER -in $privatePath -check -noout 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Generated private key is invalid: $privateCheck" }
    & $openssl.Source pkey -pubin -inform DER -in $publicPath -noout 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Generated public key is invalid' }
} finally {
    Remove-Item -LiteralPath $keyTemp -Recurse -Force
}
$oldPath = $env:PATH
try {
    $env:PATH = Join-Path $env:WINDIR 'System32'
    Assert-Throws { New-JweKeyPair } 'Missing OpenSSL must fail closed instead of downgrading encryption'
} finally {
    $env:PATH = $oldPath
}

$childComposePath = Join-Path $repoRoot 'ai-gateway\docker-compose.yml'
$childConfigJson = & docker compose --project-directory (Join-Path $repoRoot 'ai-gateway') -f $childComposePath config --format json
if ($LASTEXITCODE -ne 0) { throw 'Child compose config validation failed' }
$childConfig = ($childConfigJson -join "`n") | ConvertFrom-Json
$ollamaVolume = $childConfig.volumes.'lanlink-ollama-models'
Assert-Equal $ollamaVolume.name 'lanlink-ollama-models' 'Ollama must retain its persistent volume name'
if ($ollamaVolume.external) { throw 'Ollama volume must be created by compose instead of requiring a manual prerequisite' }
Assert-Equal $childConfig.name 'ai-gateway' 'Child compose project name must be stable'

$requiredComposeVars = @('MYSQL_ROOT_PASSWORD', 'REDIS_PASSWORD', 'MINIO_ROOT_USER', 'MINIO_ROOT_PASSWORD',
    'LANLINK_S3_ACCESS_KEY', 'LANLINK_S3_SECRET_KEY', 'RABBITMQ_USER', 'RABBITMQ_PASSWORD',
    'RABBITMQ_ERLANG_COOKIE', 'SUPPORT_PROXY_SECRET', 'SUPPORT_SANDBOX_TOKEN', 'AI_GATEWAY_API_KEY',
    'RAG_INTERNAL_SECRET')
$savedComposeEnv = @{}
foreach ($name in $requiredComposeVars) {
    $savedComposeEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    [Environment]::SetEnvironmentVariable($name, 'compose-test-value', 'Process')
}
$oldComposeProject = $env:COMPOSE_PROJECT_NAME
$env:COMPOSE_PROJECT_NAME = 'must-not-change-project'
$env:LANLINK_GPU_DEVICE = '2'
try {
    $rootComposePath = Join-Path $repoRoot 'docker-compose.yml'
    $rootConfigJson = & docker compose --project-name shopping -f $rootComposePath config --format json
    if ($LASTEXITCODE -ne 0) { throw 'Root compose config validation failed' }
    $rootConfig = ($rootConfigJson -join "`n") | ConvertFrom-Json
    $childConfigJson = & docker compose --project-name ai-gateway --project-directory (Join-Path $repoRoot 'ai-gateway') -f $childComposePath config --format json
    if ($LASTEXITCODE -ne 0) { throw 'Child compose config validation failed' }
    $childConfig = ($childConfigJson -join "`n") | ConvertFrom-Json
    Assert-Equal $childConfig.name 'ai-gateway' 'Child compose project name must ignore ambient COMPOSE_PROJECT_NAME'
    Assert-Equal $rootConfig.name 'shopping' 'Root compose project name must ignore ambient COMPOSE_PROJECT_NAME'
    Assert-Equal ($rootConfig.services.'llama-cpp'.deploy.resources.reservations.devices[0].device_ids -join ',') '2' 'llama.cpp must use the configured GPU'
    Assert-Equal ($childConfig.services.'gpu-metrics'.deploy.resources.reservations.devices[0].device_ids -join ',') '2' 'GPU metrics must use the configured GPU'
} finally {
    [Environment]::SetEnvironmentVariable('COMPOSE_PROJECT_NAME', $oldComposeProject, 'Process')
    [Environment]::SetEnvironmentVariable('LANLINK_GPU_DEVICE', $null, 'Process')
    foreach ($name in $requiredComposeVars) {
        [Environment]::SetEnvironmentVariable($name, $savedComposeEnv[$name], 'Process')
    }
}

if (-not (Get-Command Test-GpuMetricsReady -ErrorAction SilentlyContinue)) { throw 'GPU metrics readiness guard is not defined' }
$gpuTemp = Join-Path ([IO.Path]::GetTempPath()) ("lanlink-gpu-test-" + [Guid]::NewGuid().ToString('N') + '.txt')
try {
    Set-Content -LiteralPath $gpuTemp -Value 'NVIDIA Test GPU, 8188, 6974, 1214, 12' -Encoding ASCII
    Assert-Equal (Test-GpuMetricsReady $gpuTemp) $true 'Fresh valid GPU metrics must be ready'
    $gpuFile = Get-Item -LiteralPath $gpuTemp
    $gpuFile.LastWriteTimeUtc = [DateTime]::UtcNow.AddSeconds(-60)
    Assert-Equal (Test-GpuMetricsReady $gpuTemp) $false 'Stale GPU metrics must not be ready'
    Set-Content -LiteralPath $gpuTemp -Value 'unavailable' -Encoding ASCII
    Assert-Equal (Test-GpuMetricsReady $gpuTemp) $false 'Malformed GPU metrics must not be ready'
} finally {
    Remove-Item -LiteralPath $gpuTemp -Force -ErrorAction SilentlyContinue
}

$envFile = 'C:\test\lanlink.env'
$global:DockerCalls = [Collections.Generic.List[string]]::new()
$global:DockerFailAt = 0
$global:MockContainerId = 'container-id'
$global:MockInspectState = 'running|healthy|0'
$global:MockContainerLabels = 'shopping|C:\repo'

function global:docker {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$DockerArgs)
    $global:DockerCalls.Add(($DockerArgs -join ' '))
    $global:LASTEXITCODE = 0
    if ($global:DockerFailAt -gt 0 -and $global:DockerCalls.Count -eq $global:DockerFailAt) {
        $global:LASTEXITCODE = 1
        return
    }
    if ($DockerArgs -contains 'ps') {
        if (-not $global:MockContainerId) { return }
        $psIndex = [Array]::IndexOf($DockerArgs, 'ps')
        $includeStopped = ($psIndex + 1 -lt $DockerArgs.Count -and $DockerArgs[$psIndex + 1] -eq '-aq')
        if ($includeStopped -or $global:MockInspectState -notlike 'exited|*') {
            return $global:MockContainerId
        }
        return
    }
    if ($DockerArgs[0] -eq 'inspect') {
        $formatIndex = [Array]::IndexOf($DockerArgs, '--format')
        if ($formatIndex -ge 0 -and $DockerArgs[$formatIndex + 1] -like '*Config.Labels*') {
            return $global:MockContainerLabels
        }
        return $global:MockInspectState
    }
}

Assert-Equal (Test-ComposeServiceReady 'root.yml' 'mysql') $true 'Healthy service must be ready'
$global:MockInspectState = 'running|none|0'
Assert-Equal (Test-ComposeServiceReady 'root.yml' 'mailpit') $true 'Service without healthcheck must be ready'
$global:MockInspectState = 'running|starting|0'
Assert-Equal (Test-ComposeServiceReady 'root.yml' 'mysql') $false 'Starting service must not be ready'
$global:MockInspectState = 'exited|none|0'
Assert-Equal (Test-ComposeServiceReady 'root.yml' 'minio-init') $false 'Exited service must not satisfy running readiness'
Assert-Equal (Test-ComposeServiceReady 'root.yml' 'minio-init' -Completed) $true 'Successful one-shot must be complete'
$global:MockInspectState = 'exited|none|1'
Assert-Equal (Test-ComposeServiceReady 'root.yml' 'minio-init' -Completed) $false 'Failed one-shot must not be complete'
$global:MockContainerId = ''
Assert-Equal (Test-ComposeServiceReady 'root.yml' 'mysql') $false 'Missing container must not be ready'
$global:MockContainerId = 'container-id'
$global:MockInspectState = 'running|healthy|0'

$global:SleepCalls = 0
function global:Say { param($msg, $color) }
function global:Start-Sleep {
    param($Seconds)
    $global:SleepCalls++
    [Threading.Thread]::Sleep(1)
}
$global:MockInspectState = 'exited|none|1'
Assert-Equal (Wait-ComposeServiceReady 'root.yml' 'minio-init' -Completed -timeoutSec 0.2) $false 'Failed one-shot must fail readiness'
Assert-Equal $global:SleepCalls 0 'Failed one-shot must fail immediately instead of waiting for timeout'
$global:MockInspectState = 'running|healthy|0'
Remove-Item Function:\Start-Sleep

$global:DockerCalls.Clear()
Assert-Equal (Test-ComposeServiceReady 'child.yml' 'ollama' 'C:\repo\ai-gateway' -projectName 'ai-gateway') $true 'Child service must resolve through its project directory'
$childCall = $global:DockerCalls | Where-Object { $_ -like '*--project-name ai-gateway*--project-directory C:\repo\ai-gateway*ps -q ollama*' } | Select-Object -First 1
if (-not $childCall) { throw 'Child compose query omitted its project name or --project-directory' }

if (-not (Get-Command Stop-ComposeServiceForHostPort -ErrorAction SilentlyContinue)) { throw 'Container ownership guard is not defined' }
$global:MockContainerLabels = 'shopping|C:\repo'
$global:DockerCalls.Clear()
Stop-ComposeServiceForHostPort 'root.yml' $envFile 'backend' 'shopping' 'C:\repo'
$stopCall = $global:DockerCalls | Where-Object { $_ -eq 'stop container-id' } | Select-Object -First 1
if (-not $stopCall) { throw 'Owned backend container must be stopped by exact ID' }
$global:DockerCalls.Clear()
$global:MockContainerLabels = 'other|C:\repo'
Assert-Throws { Stop-ComposeServiceForHostPort 'root.yml' $envFile 'backend' 'shopping' 'C:\repo' } 'Foreign compose project must never be stopped'
$global:DockerCalls.Clear()
$global:MockContainerLabels = 'shopping|C:\other-repo'
Assert-Throws { Stop-ComposeServiceForHostPort 'root.yml' $envFile 'backend' 'shopping' 'C:\repo' } 'Container from another checkout must never be stopped'
$global:MockContainerLabels = 'shopping|C:\repo'
$global:MockContainerId = ''
$global:DockerCalls.Clear()
Stop-ComposeServiceForHostPort 'root.yml' $envFile 'backend' 'shopping' 'C:\repo'
Assert-Equal $global:DockerCalls.Count 1 'Missing container must only perform the ownership query'
$global:MockContainerId = 'container-id'

$global:DockerCalls.Clear()
Invoke-ComposeChecked -arguments @('compose', 'up', '-d', 'mysql')
$global:DockerCalls.Clear()
$global:DockerFailAt = 1
Assert-Throws { Invoke-ComposeChecked -arguments @('compose', 'up', '-d', 'mysql') } 'Non-zero compose exit must throw'
$global:DockerFailAt = 0

function global:Say { param($msg, $color) }
$global:WaitCalls = [Collections.Generic.List[string]]::new()
function global:Wait-ComposeServiceReady {
    param($file, $service, $projectDirectory = $null, [switch]$Completed, $timeoutSec = 300, $projectName = 'shopping')
    $global:WaitCalls.Add("$service|$([bool]$Completed)|$timeoutSec|$projectName")
    return $true
}
$global:GpuWaitCalls = [Collections.Generic.List[string]]::new()
function global:Wait-GpuMetricsReady {
    param($path, $timeoutSec = 30, $maxAgeSec = 15)
    $global:GpuWaitCalls.Add("$path|$timeoutSec|$maxAgeSec")
    return $true
}

$tryAst = $ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.TryStatementAst] }, $false) |
    Where-Object { $_.Body.Extent.Text -like '*Invoke-ComposeChecked*' } |
    Select-Object -First 1
if (-not $tryAst) { throw 'Docker startup try block not found' }
$dockerBody = [scriptblock]::Create(($tryAst.Body.Statements | ForEach-Object { $_.Extent.Text }) -join "`n")
$composeFile = 'C:\repo\docker-compose.yml'
$aiComposeFile = 'C:\repo\ai-gateway\docker-compose.yml'
$aiProjectDir = 'C:\repo\ai-gateway'
$oldEAP = 'Stop'
$global:MockContainerId = ''

$global:DockerCalls.Clear()
$global:WaitCalls.Clear()
$global:GpuWaitCalls.Clear()
& $dockerBody
Assert-Equal $global:DockerCalls.Count 6 'Expected four compose starts and two backend/frontend port checks'
Assert-Equal $global:DockerCalls[0] "compose --env-file $envFile --project-name shopping -f $composeFile up -d mysql redis minio rabbitmq mailpit support-learning-sandbox minio-init" 'Root network/base services must start first'
Assert-Equal $global:DockerCalls[1] "compose --env-file $envFile --project-name ai-gateway --project-directory $aiProjectDir -f $aiComposeFile up -d ollama gpu-metrics" 'Ollama/GPU sandbox must use its real directory'
Assert-Equal $global:DockerCalls[2] "compose --env-file $envFile --project-name ai-gateway --project-directory $aiProjectDir -f $aiComposeFile up -d model-warmup" 'Model warmup must be started explicitly'
Assert-Equal $global:DockerCalls[3] "compose --env-file $envFile --project-name shopping -f $composeFile up -d ai-gateway llama-cpp" 'Gateway/llama.cpp must start after their dependencies'
Assert-Equal $global:WaitCalls.Count 13 'Every required service must be waited on'
Assert-Equal ($global:WaitCalls -contains 'minio-init|True|300|shopping') $true 'minio-init must await successful completion'
Assert-Equal ($global:WaitCalls -contains 'model-warmup|True|600|ai-gateway') $true 'Warmup must await successful completion in the child project'
Assert-Equal ($global:WaitCalls -contains 'llama-model-init|True|900|shopping') $true 'Model import must await successful completion'
Assert-Equal ($global:WaitCalls -contains 'gpu-metrics|False|300|ai-gateway') $true 'GPU sidecar must use the child project'
Assert-Equal ($global:GpuWaitCalls -join ';') "$aiProjectDir\metrics\gpu.txt|30|15" 'Launcher must require fresh valid GPU metrics before inference starts'

$global:DockerCalls.Clear()
$global:DockerFailAt = 2
Assert-Throws { & $dockerBody } 'Child compose failure must stop the launcher'
$global:DockerFailAt = 0

if (-not (Get-Command Stop-OwnedBackendProcess -ErrorAction SilentlyContinue)) { throw 'Backend process ownership guard is not defined' }
$global:StoppedProcessIds = [Collections.Generic.List[int]]::new()
$global:MockBackendConnections = @([pscustomobject]@{ OwningProcess = 4321 })
$global:MockBackendProcess = [pscustomobject]@{ CommandLine = 'java -jar "C:\repo\backend\target\lanlink-shopping.jar"' }
function global:Get-NetTCPConnection { param($LocalPort, $State, $ErrorAction); return $global:MockBackendConnections }
function global:Get-CimInstance { param($ClassName, $Filter); return $global:MockBackendProcess }
function global:Stop-Process { param($Id, [switch]$Force, $ErrorAction); $global:StoppedProcessIds.Add($Id) }
Stop-OwnedBackendProcess 8080 'C:\repo\backend\target\lanlink-shopping.jar'
Assert-Equal ($global:StoppedProcessIds -join ',') '4321' 'Owned backend process must stop by exact PID'
$global:StoppedProcessIds.Clear()
$global:MockBackendProcess = [pscustomobject]@{ CommandLine = 'java -jar "C:\other\lanlink-shopping.jar"' }
Assert-Throws { Stop-OwnedBackendProcess 8080 'C:\repo\backend\target\lanlink-shopping.jar' } 'Unrelated process on port 8080 must never be stopped'
Assert-Equal $global:StoppedProcessIds.Count 0 'Foreign process must remain running'

if (-not (Get-Command Wait-BackendReady -ErrorAction SilentlyContinue)) { throw 'Wait-BackendReady is not defined by the launcher' }
function global:Check-Service { param($url, $timeoutSec = 2); return $false }
$exitedBackend = [pscustomobject]@{ HasExited = $true; ExitCode = 7 }
Assert-Throws { Wait-BackendReady $exitedBackend 'C:\missing.out.log' 'C:\missing.err.log' 0 } 'Exited backend must stop the launcher'
$runningBackend = [pscustomobject]@{ HasExited = $false; ExitCode = $null }
Assert-Throws { Wait-BackendReady $runningBackend 'C:\missing.out.log' 'C:\missing.err.log' 0 } 'Backend readiness timeout must stop the launcher'

if (-not (Get-Command Test-HttpStatusReady -ErrorAction SilentlyContinue)) { throw 'Test-HttpStatusReady is not defined by the launcher' }
Assert-Equal (Test-HttpStatusReady 200) $true 'HTTP 200 must count as ready'
Assert-Equal (Test-HttpStatusReady 302) $true 'HTTP redirect must count as reachable'
Assert-Equal (Test-HttpStatusReady 503) $false 'HTTP 503 must not count as healthy'
Assert-Equal (Test-HttpStatusReady 500) $false 'HTTP 500 must not count as healthy'

Write-Host 'start-local-env behavior tests: PASS'
