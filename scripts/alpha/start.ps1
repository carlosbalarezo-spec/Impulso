. (Join-Path $PSScriptRoot 'common.ps1')

try {
  $settings = Get-AlphaSettings
  Assert-AlphaDockerAvailable
  Start-AlphaDatabase $settings
  Invoke-AlphaMigrations $settings 'apply'
  Invoke-AlphaMigrations $settings 'validate'

  if ($null -ne (Get-AlphaWebProcess $settings)) {
    if (Test-AlphaWebHealth $settings) {
      Write-Host "Alpha 0.3 is already ready at http://127.0.0.1:$($settings.WebPort)"
      exit 0
    }
    throw 'A recorded Alpha web process exists but is not healthy. Run npm.cmd run alpha:stop, then retry.'
  }
  Remove-AlphaWebState $settings

  $stdout = Join-Path $settings.StateDirectory 'web.stdout.log'
  $stderr = Join-Path $settings.StateDirectory 'web.stderr.log'
  $webScript = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'web.ps1'))
  $powerShell = (Get-Command powershell.exe -ErrorAction Stop).Source
  $process = Start-Process -FilePath $powerShell `
    -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$webScript`"") `
    -WorkingDirectory $settings.RepositoryRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  $state = [ordered]@{
    processId = $process.Id
    startedAt = $process.StartTime.ToUniversalTime().ToString('o')
    script = $webScript
    url = "http://127.0.0.1:$($settings.WebPort)"
  } | ConvertTo-Json
  [IO.File]::WriteAllText($settings.WebStateFile, $state, (New-Object Text.UTF8Encoding($false)))

  $deadline = [DateTime]::UtcNow.AddSeconds(120)
  do {
    if (Test-AlphaWebHealth $settings) {
      Write-Host "Alpha 0.3 Live Intelligence Pilot is ready: http://127.0.0.1:$($settings.WebPort)"
      Write-Host 'Persistence: PostgreSQL. Interview engine: explicit deterministic demo or probe-validated BYOK. Actor: server-owned local Alpha actor.'
      exit 0
    }
    if ($process.HasExited) { break }
    Start-Sleep -Seconds 1
    $process.Refresh()
  } while ([DateTime]::UtcNow -lt $deadline)

  Stop-AlphaWebProcess $settings
  $tail = if (Test-Path -LiteralPath $stderr) { (Get-Content -LiteralPath $stderr -Tail 30) -join [Environment]::NewLine } else { '' }
  throw "Alpha web application did not become ready.`n$tail"
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
