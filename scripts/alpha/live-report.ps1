. (Join-Path $PSScriptRoot 'common.ps1')

try {
  $settings = Get-AlphaSettings
  if (-not (Test-AlphaWebHealth $settings)) {
    throw 'Alpha 0.3 is not ready. Run npm.cmd run alpha:start first.'
  }
  $result = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:$($settings.WebPort)/api/alpha-live?report=true" -TimeoutSec 30
  $credentialProperty = $result.status.PSObject.Properties['credential']
  $credential = if ($null -eq $credentialProperty) { $null } else { $credentialProperty.Value }
  if ($null -eq $credential -or $credential.verificationStatus -ne 'verified' -or -not $credential.available) {
    [Console]::Error.WriteLine('No verified available BYOK credential exists. Reconnect it in the Alpha settings UI before producing a live report.')
    exit 2
  }
  $result | ConvertTo-Json -Depth 12
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
