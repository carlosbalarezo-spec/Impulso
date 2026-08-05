param([switch]$confirm)

if (-not $confirm) {
  Write-Error 'Refusing to reset Alpha data. Rerun exactly: npm.cmd run alpha:reset -- --confirm'
  exit 64
}

. (Join-Path $PSScriptRoot 'common.ps1')

try {
  $settings = Get-AlphaSettings
  Assert-AlphaDockerAvailable
  Stop-AlphaWebProcess $settings
  if (Test-AlphaContainerExists $settings) {
    Assert-AlphaContainerOwnership $settings
    & docker container rm --force $settings.ContainerName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to remove the isolated Alpha PostgreSQL container.' }
  }
  if (Test-AlphaVolumeExists $settings) {
    Assert-AlphaVolumeOwnership $settings
    & docker volume rm $settings.VolumeName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to remove the isolated Alpha PostgreSQL volume.' }
  }
  Start-AlphaDatabase $settings
  Invoke-AlphaMigrations $settings 'apply'
  Invoke-AlphaMigrations $settings 'validate'
  Write-Host 'Alpha 0.1 data was reset only after confirmation. A new empty isolated Alpha database is ready.'
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
