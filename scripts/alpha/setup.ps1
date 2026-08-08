. (Join-Path $PSScriptRoot 'common.ps1')

try {
  $settings = Get-AlphaSettings
  Assert-AlphaDockerAvailable
  Start-AlphaDatabase $settings
  Invoke-AlphaMigrations $settings 'apply'
  Invoke-AlphaMigrations $settings 'validate'
  Write-Host 'Alpha 0.2 PostgreSQL is healthy, isolated, and migrated.'
  Write-Host "Database endpoint: 127.0.0.1:$($settings.DatabasePort) (local machine only)"
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
