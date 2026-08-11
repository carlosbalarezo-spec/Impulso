Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:AlphaRepositoryRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$script:AlphaStateDirectory = Join-Path $script:AlphaRepositoryRoot '.alpha'
$script:AlphaEnvironmentFile = Join-Path $script:AlphaStateDirectory 'alpha.env'
$script:AlphaWebStateFile = Join-Path $script:AlphaStateDirectory 'web-process.json'
$script:AlphaLabelName = 'com.impulso.environment'
$script:AlphaLabelValue = 'alpha-0.1-local'
$script:AlphaProjectLabelName = 'com.impulso.project'
$script:AlphaProjectLabelValue = 'impulso'

function New-AlphaStateDirectory {
  if (-not (Test-Path -LiteralPath $script:AlphaStateDirectory -PathType Container)) {
    [void](New-Item -ItemType Directory -Path $script:AlphaStateDirectory)
  }
}

function New-AlphaCredentialFile {
  New-AlphaStateDirectory
  if (Test-Path -LiteralPath $script:AlphaEnvironmentFile -PathType Leaf) { return }

  $bytes = New-Object byte[] 24
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
  $password = ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
  $content = @(
    'POSTGRES_USER=impulso_alpha'
    "POSTGRES_PASSWORD=$password"
    'POSTGRES_DB=impulso_alpha_01'
    'POSTGRES_PORT=55432'
    'WEB_PORT=3101'
  ) -join [Environment]::NewLine
  [IO.File]::WriteAllText($script:AlphaEnvironmentFile, "$content$([Environment]::NewLine)", (New-Object Text.UTF8Encoding($false)))
}

function Test-AlphaInitialized {
  return Test-Path -LiteralPath $script:AlphaEnvironmentFile -PathType Leaf
}

function Get-AlphaSettings {
  New-AlphaCredentialFile
  $values = @{}
  foreach ($line in [IO.File]::ReadAllLines($script:AlphaEnvironmentFile)) {
    if ([string]::IsNullOrWhiteSpace($line) -or $line.TrimStart().StartsWith('#')) { continue }
    $pair = $line.Split('=', 2)
    if ($pair.Count -ne 2 -or [string]::IsNullOrWhiteSpace($pair[0])) {
      throw "Invalid Alpha environment entry in $script:AlphaEnvironmentFile"
    }
    $values[$pair[0]] = $pair[1]
  }
  foreach ($required in @('POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'POSTGRES_PORT', 'WEB_PORT')) {
    if (-not $values.ContainsKey($required) -or [string]::IsNullOrWhiteSpace($values[$required])) {
      throw "Alpha environment is missing $required"
    }
  }
  return [pscustomobject]@{
    RepositoryRoot = $script:AlphaRepositoryRoot
    StateDirectory = $script:AlphaStateDirectory
    EnvironmentFile = $script:AlphaEnvironmentFile
    WebStateFile = $script:AlphaWebStateFile
    ContainerName = 'impulso-alpha-0-1-postgres'
    VolumeName = 'impulso-alpha-0-1-postgres-data'
    NetworkName = 'impulso-alpha-0-1-network'
    Image = 'postgres:17-alpine'
    DatabaseUser = [string]$values.POSTGRES_USER
    DatabasePassword = [string]$values.POSTGRES_PASSWORD
    DatabaseName = [string]$values.POSTGRES_DB
    DatabasePort = [int]$values.POSTGRES_PORT
    WebPort = [int]$values.WEB_PORT
  }
}

function Invoke-AlphaDockerProbe([scriptblock]$Operation) {
  $previousPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'SilentlyContinue'
    & $Operation 2>$null | Out-Null
    return $LASTEXITCODE -eq 0
  } finally {
    $ErrorActionPreference = $previousPreference
  }
}

function Assert-AlphaDockerAvailable {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker CLI is unavailable. Install Docker Desktop; this script cannot fix Docker absence automatically.'
  }
  if (-not (Invoke-AlphaDockerProbe { & docker info --format '{{.ServerVersion}}' })) {
    throw 'Docker Desktop is not running. Start Docker Desktop and rerun the command; this script does not start or repair Docker automatically.'
  }
}

function Assert-AlphaImageAvailable([pscustomobject]$Settings) {
  if (-not (Invoke-AlphaDockerProbe { & docker image inspect $Settings.Image })) {
    throw "Required local image $($Settings.Image) is unavailable. This offline-safe workflow never pulls implicitly; preload the approved image, then rerun."
  }
}

function Test-AlphaContainerExists([pscustomobject]$Settings) {
  return Invoke-AlphaDockerProbe { & docker container inspect $Settings.ContainerName }
}

function Test-AlphaVolumeExists([pscustomobject]$Settings) {
  return Invoke-AlphaDockerProbe { & docker volume inspect $Settings.VolumeName }
}

function Test-AlphaNetworkExists([pscustomobject]$Settings) {
  return Invoke-AlphaDockerProbe { & docker network inspect $Settings.NetworkName }
}

function Assert-AlphaContainerOwnership([pscustomobject]$Settings) {
  if (-not (Test-AlphaContainerExists $Settings)) { return }
  $labels = (& docker container inspect --format '{{json .Config.Labels}}' $Settings.ContainerName) | ConvertFrom-Json
  $environmentLabel = [string]$labels.PSObject.Properties[$script:AlphaLabelName].Value
  $projectLabel = [string]$labels.PSObject.Properties[$script:AlphaProjectLabelName].Value
  if ($LASTEXITCODE -ne 0 -or $environmentLabel -ne $script:AlphaLabelValue -or $projectLabel -ne $script:AlphaProjectLabelValue) {
    throw "Container name $($Settings.ContainerName) is not owned by the IMPULSO Alpha environment; refusing to touch it."
  }
}

function Assert-AlphaVolumeOwnership([pscustomobject]$Settings) {
  if (-not (Test-AlphaVolumeExists $Settings)) { return }
  $labels = (& docker volume inspect --format '{{json .Labels}}' $Settings.VolumeName) | ConvertFrom-Json
  $environmentLabel = [string]$labels.PSObject.Properties[$script:AlphaLabelName].Value
  $projectLabel = [string]$labels.PSObject.Properties[$script:AlphaProjectLabelName].Value
  if ($LASTEXITCODE -ne 0 -or $environmentLabel -ne $script:AlphaLabelValue -or $projectLabel -ne $script:AlphaProjectLabelValue) {
    throw "Volume name $($Settings.VolumeName) is not owned by the IMPULSO Alpha environment; refusing to touch it."
  }
}

function Assert-AlphaNetworkOwnership([pscustomobject]$Settings) {
  if (-not (Test-AlphaNetworkExists $Settings)) { return }
  $labels = (& docker network inspect --format '{{json .Labels}}' $Settings.NetworkName) | ConvertFrom-Json
  $environmentLabel = [string]$labels.PSObject.Properties[$script:AlphaLabelName].Value
  $projectLabel = [string]$labels.PSObject.Properties[$script:AlphaProjectLabelName].Value
  if ($LASTEXITCODE -ne 0 -or $environmentLabel -ne $script:AlphaLabelValue -or $projectLabel -ne $script:AlphaProjectLabelValue) {
    throw "Network name $($Settings.NetworkName) is not owned by the IMPULSO Alpha environment; refusing to touch it."
  }
}

function Initialize-AlphaDockerResources([pscustomobject]$Settings) {
  Assert-AlphaImageAvailable $Settings
  Assert-AlphaContainerOwnership $Settings
  Assert-AlphaVolumeOwnership $Settings
  Assert-AlphaNetworkOwnership $Settings

  if (-not (Test-AlphaNetworkExists $Settings)) {
    & docker network create --driver bridge --label "$script:AlphaLabelName=$script:AlphaLabelValue" --label "$script:AlphaProjectLabelName=$script:AlphaProjectLabelValue" $Settings.NetworkName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to create the isolated Alpha Docker network.' }
  }
  if (-not (Test-AlphaVolumeExists $Settings)) {
    & docker volume create --label "$script:AlphaLabelName=$script:AlphaLabelValue" --label "$script:AlphaProjectLabelName=$script:AlphaProjectLabelValue" $Settings.VolumeName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to create the isolated Alpha PostgreSQL volume.' }
  }
  if (-not (Test-AlphaContainerExists $Settings)) {
    $publish = "127.0.0.1:$($Settings.DatabasePort):5432"
    & docker container create --pull never --name $Settings.ContainerName `
      --label "$script:AlphaLabelName=$script:AlphaLabelValue" `
      --label "$script:AlphaProjectLabelName=$script:AlphaProjectLabelValue" `
      --network $Settings.NetworkName `
      --env-file $Settings.EnvironmentFile `
      --publish $publish `
      --volume "$($Settings.VolumeName):/var/lib/postgresql/data" `
      --health-cmd "pg_isready -U $($Settings.DatabaseUser) -d $($Settings.DatabaseName)" `
      --health-interval 2s --health-timeout 3s --health-retries 30 --restart no `
      $Settings.Image | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to create the isolated Alpha PostgreSQL container.' }
  }
  Assert-AlphaContainerOwnership $Settings
}

function Wait-AlphaPostgres([pscustomobject]$Settings, [int]$TimeoutSeconds = 90) {
  $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
  do {
    $state = (& docker container inspect --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' $Settings.ContainerName 2>$null)
    if ($LASTEXITCODE -eq 0 -and $state.Trim() -eq 'running|healthy') { return }
    Start-Sleep -Seconds 1
  } while ([DateTime]::UtcNow -lt $deadline)
  $logs = (& docker container logs --tail 30 $Settings.ContainerName 2>&1) -join [Environment]::NewLine
  throw "Alpha PostgreSQL did not become healthy within $TimeoutSeconds seconds.`n$logs"
}

function Start-AlphaDatabase([pscustomobject]$Settings) {
  Initialize-AlphaDockerResources $Settings
  $state = (& docker container inspect --format '{{.State.Status}}' $Settings.ContainerName).Trim()
  if ($state -ne 'running') {
    & docker container start $Settings.ContainerName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to start the isolated Alpha PostgreSQL container.' }
  }
  Wait-AlphaPostgres $Settings
}

function Set-AlphaApplicationEnvironment([pscustomobject]$Settings, [ValidateSet('apply', 'validate')][string]$MigrationMode = 'validate') {
  $env:PROFILE_ANAMNESIS_MODE = 'development'
  $env:PROFILE_ANAMNESIS_PERSISTENCE = 'postgres'
  $env:PROFILE_ANAMNESIS_DEVELOPMENT_DEMO = 'true'
  $env:PROFILE_ANAMNESIS_ALPHA_LOCAL_DEMO = 'true'
  $env:PROFILE_ANAMNESIS_UAT_LOCAL_DEMO = 'true'
  $env:IMPULSO_PRODUCT_ENTRY_GATE = 'true'
  $env:IMPULSO_AUTH_LOCAL_UAT = 'true'
  $systemMediaTools = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links'
  $bundledMediaTools = Join-Path $Settings.RepositoryRoot 'node_modules\@remotion\compositor-win32-x64-msvc'
  $mediaTools = if (Test-Path -LiteralPath (Join-Path $systemMediaTools 'ffmpeg.exe')) { $systemMediaTools } else { $bundledMediaTools }
  $env:FFMPEG_PATH = Join-Path $mediaTools 'ffmpeg.exe'
  $env:FFPROBE_PATH = Join-Path $mediaTools 'ffprobe.exe'
  $env:PROFILE_ANAMNESIS_DETERMINISTIC_MODEL_DEMO = 'true'
  $env:PROFILE_ANAMNESIS_LIVE_PROVIDER_VALIDATION = 'true'
  $env:PROFILE_ANAMNESIS_DATABASE_URL = "postgresql://$($Settings.DatabaseUser):$($Settings.DatabasePassword)@127.0.0.1:$($Settings.DatabasePort)/$($Settings.DatabaseName)"
  $env:PROFILE_ANAMNESIS_DATABASE_POOL_MAX = '6'
  $env:PROFILE_ANAMNESIS_DATABASE_STATEMENT_TIMEOUT_MS = '15000'
  $env:PROFILE_ANAMNESIS_MIGRATION_MODE = $MigrationMode
  $env:NEXT_TELEMETRY_DISABLED = '1'
  $env:IMPULSO_ALPHA_POSTGRES_CONTAINER = $Settings.ContainerName
}

function Invoke-AlphaMigrations([pscustomobject]$Settings, [ValidateSet('apply', 'validate')][string]$Mode) {
  Set-AlphaApplicationEnvironment $Settings $Mode
  Push-Location $Settings.RepositoryRoot
  try {
    & npm.cmd run migrate:profile-anamnesis:postgres
    if ($LASTEXITCODE -ne 0) { throw "Alpha PostgreSQL migration $Mode failed." }
  } finally {
    Pop-Location
  }
}

function Get-AlphaWebProcess([pscustomobject]$Settings) {
  if (-not (Test-Path -LiteralPath $Settings.WebStateFile -PathType Leaf)) { return $null }
  try {
    $state = [IO.File]::ReadAllText($Settings.WebStateFile) | ConvertFrom-Json
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$state.processId)" -ErrorAction Stop
    $expectedScript = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'web.ps1'))
    if (([string]$process.CommandLine).IndexOf($expectedScript, [StringComparison]::OrdinalIgnoreCase) -lt 0) { return $null }
    return $process
  } catch {
    return $null
  }
}

function Remove-AlphaWebState([pscustomobject]$Settings) {
  if (Test-Path -LiteralPath $Settings.WebStateFile -PathType Leaf) {
    [IO.File]::Delete($Settings.WebStateFile)
  }
}

function Stop-AlphaWebProcess([pscustomobject]$Settings) {
  $process = Get-AlphaWebProcess $Settings
  if ($null -eq $process) {
    Remove-AlphaWebState $Settings
    return
  }
  $previousPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'SilentlyContinue'
    & taskkill.exe /PID ([string]$process.ProcessId) /T 2>$null | Out-Null
    $gracefulExitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousPreference
  }
  if ($gracefulExitCode -ne 0 -and $null -ne (Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$process.ProcessId)" -ErrorAction SilentlyContinue)) {
    & taskkill.exe /PID ([string]$process.ProcessId) /T /F | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to stop the recorded Alpha web process safely.' }
  }
  Remove-AlphaWebState $Settings
}

function Test-AlphaWebHealth([pscustomobject]$Settings) {
  try {
    $health = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:$($Settings.WebPort)/api/profile-anamnesis/health" -TimeoutSec 4
    return $health.ok -eq $true -and $health.environment.label -eq 'Alpha 0.3 Live Intelligence Pilot' -and $health.environment.persistence -eq 'postgres'
  } catch {
    return $false
  }
}
