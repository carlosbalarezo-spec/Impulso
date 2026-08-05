. (Join-Path $PSScriptRoot 'common.ps1')

$settings = Get-AlphaSettings
Set-AlphaApplicationEnvironment $settings 'validate'
Set-Location $settings.RepositoryRoot
& npm.cmd run dev -- --hostname 127.0.0.1 --port $settings.WebPort
exit $LASTEXITCODE
