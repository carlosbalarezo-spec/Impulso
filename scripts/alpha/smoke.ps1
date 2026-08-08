. (Join-Path $PSScriptRoot 'common.ps1')

try {
  $settings = Get-AlphaSettings
  Assert-AlphaDockerAvailable
  if ($null -ne (Get-AlphaWebProcess $settings)) {
    throw 'Stop the Alpha web application before the restart smoke test: npm.cmd run alpha:stop'
  }
  Start-AlphaDatabase $settings
  Invoke-AlphaMigrations $settings 'apply'
  Set-AlphaApplicationEnvironment $settings 'validate'
  Push-Location $settings.RepositoryRoot
  try {
    & node --import tsx src/tests/alpha_identity_smoke.ts
    if ($LASTEXITCODE -ne 0) { throw 'Alpha 0.2 PostgreSQL smoke flow failed.' }
  } finally {
    Pop-Location
  }
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
