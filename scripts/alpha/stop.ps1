. (Join-Path $PSScriptRoot 'common.ps1')

try {
  if (-not (Test-AlphaInitialized)) {
    Write-Host 'Alpha 0.3 is not initialized; nothing was stopped and no data was changed.'
    exit 0
  }
  $settings = Get-AlphaSettings
  Assert-AlphaDockerAvailable
  Stop-AlphaWebProcess $settings
  if (Test-AlphaContainerExists $settings) {
    Assert-AlphaContainerOwnership $settings
    $state = (& docker container inspect --format '{{.State.Status}}' $settings.ContainerName).Trim()
    if ($state -eq 'running') {
      & docker container stop --time 20 $settings.ContainerName | Out-Null
      if ($LASTEXITCODE -ne 0) { throw 'Unable to stop the isolated Alpha PostgreSQL container.' }
    }
  }
  Write-Host 'Alpha 0.3 application and PostgreSQL are stopped. The isolated PostgreSQL volume was preserved.'
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
