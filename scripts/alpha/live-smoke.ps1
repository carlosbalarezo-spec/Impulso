. (Join-Path $PSScriptRoot 'common.ps1')

try {
  $settings = Get-AlphaSettings
  if (-not (Test-AlphaWebHealth $settings)) {
    throw 'Alpha 0.3 is not ready. Run npm.cmd run alpha:start first.'
  }
  $status = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:$($settings.WebPort)/api/alpha-live" -TimeoutSec 15
  $credentialProperty = $status.status.PSObject.Properties['credential']
  $credential = if ($null -eq $credentialProperty) { $null } else { $credentialProperty.Value }
  if ($null -eq $credential -or $credential.verificationStatus -ne 'verified' -or -not $credential.available) {
    [Console]::Error.WriteLine('No verified available BYOK credential exists. Configure or reconnect it in the Alpha settings UI.')
    exit 2
  }
  if (-not $status.status.readyForSmoke) {
    [Console]::Error.WriteLine('The selected provider/model is not eligible for Lane A. Review capabilities, pricing acknowledgement, budgets, and fallback in Alpha settings.')
    exit 2
  }
  Write-Host "Selected provider/model: $($status.status.provider) / $($status.status.model) · reasoning $($status.status.normalizedReasoningLevel)"
  Write-Host 'This sends one small synthetic request to the selected real provider and may incur provider cost.'
  $confirmation = Read-Host 'Type LIVE to continue'
  if ($confirmation -cne 'LIVE') {
    [Console]::Error.WriteLine('Live smoke cancelled before any provider request.')
    exit 64
  }
  $body = @{ action = 'synthetic_smoke'; costAcknowledged = $true } | ConvertTo-Json
  $result = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$($settings.WebPort)/api/alpha-live" `
    -ContentType 'application/json' -Body $body -TimeoutSec 90
  $result | ConvertTo-Json -Depth 12
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
