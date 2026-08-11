. (Join-Path $PSScriptRoot 'common.ps1')

try {
  $settings = Get-AlphaSettings
  Assert-AlphaDockerAvailable
  Start-AlphaDatabase $settings
  Set-AlphaApplicationEnvironment $settings 'validate'
  $env:PROFILE_ANAMNESIS_TEST_DATABASE_URL = $env:PROFILE_ANAMNESIS_DATABASE_URL
  Push-Location $settings.RepositoryRoot
  try {
    & npm.cmd run test:profile-anamnesis-postgres
    if ($LASTEXITCODE -ne 0) { throw 'Profile Anamnesis PostgreSQL regression lane failed.' }
    & npm.cmd run test:editorial-workflow-postgres
    if ($LASTEXITCODE -ne 0) { throw 'Phase 4 editorial PostgreSQL regression lane failed.' }
    & npm.cmd run test:production-workflow-postgres
    if ($LASTEXITCODE -ne 0) { throw 'Phase 5 production PostgreSQL regression lane failed.' }
    & npm.cmd run test:product-entry-postgres
    if ($LASTEXITCODE -ne 0) { throw 'IMP-CX-0005 product entry PostgreSQL lane failed.' }
  } finally {
    Pop-Location
  }
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
