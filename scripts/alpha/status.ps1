. (Join-Path $PSScriptRoot 'common.ps1')

try {
  if (-not (Test-AlphaInitialized)) {
    Write-Host 'Alpha 0.1 local status'
    Write-Host '  PostgreSQL: not initialized'
    Write-Host '  Migrations: not applied'
    Write-Host '  Web: stopped'
    Write-Host '  Run: npm.cmd run alpha:start'
    exit 0
  }
  $settings = Get-AlphaSettings
  Assert-AlphaDockerAvailable
  $databaseState = 'not created'
  $migrationState = 'not checked'
  if (Test-AlphaContainerExists $settings) {
    Assert-AlphaContainerOwnership $settings
    $containerStatus = (& docker container inspect --format '{{.State.Status}}' $settings.ContainerName).Trim()
    if ($containerStatus -eq 'running') {
      $containerHealth = (& docker container inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}no health check{{end}}' $settings.ContainerName).Trim()
      $databaseState = "$containerStatus / $containerHealth"
    } else {
      $databaseState = "$containerStatus / data volume preserved"
    }
    if ($containerStatus -eq 'running' -and $containerHealth -eq 'healthy') {
      try {
        Invoke-AlphaMigrations $settings 'validate'
        $migrationState = 'valid'
      } catch {
        $migrationState = "invalid: $($_.Exception.Message)"
      }
    }
  }
  $webProcess = Get-AlphaWebProcess $settings
  $webState = if ($null -eq $webProcess) { 'stopped' } elseif (Test-AlphaWebHealth $settings) { 'ready' } else { 'running but not ready' }
  Write-Host 'Alpha 0.1 local status'
  Write-Host "  PostgreSQL: $databaseState"
  Write-Host "  Migrations: $migrationState"
  Write-Host "  Web: $webState"
  Write-Host "  URL: http://127.0.0.1:$($settings.WebPort)"
  Write-Host '  Persistence: PostgreSQL only; no memory fallback'
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
