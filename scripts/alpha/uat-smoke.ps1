. (Join-Path $PSScriptRoot 'common.ps1')

try {
  $settings = Get-AlphaSettings
  Assert-AlphaDockerAvailable
  if (-not (Test-AlphaWebHealth $settings)) {
    throw 'The canonical Alpha web application is not healthy.'
  }

  $baseUrl = "http://127.0.0.1:$($settings.WebPort)"
  $webSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $health = Invoke-RestMethod -Method Get -Uri "$baseUrl/api/profile-anamnesis/health" -WebSession $webSession -TimeoutSec 10
  $auth = Invoke-RestMethod -Method Get -Uri "$baseUrl/api/product/auth/config" -WebSession $webSession -TimeoutSec 10
  if ($auth.providers.localUat.available -ne $true -or $auth.providers.firebase.mode -ne 'NO_CONFIGURADO') {
    throw 'The local UAT auth adapter or honest Firebase state is unavailable.'
  }
  $headers = @{ 'x-impulso-csrf' = [string]$auth.csrfToken; 'Origin' = $baseUrl }
  $login = Invoke-RestMethod -Method Post -Uri "$baseUrl/api/product/auth/login" -WebSession $webSession -Headers $headers -ContentType 'application/json' -Body '{"provider":"local-uat"}' -TimeoutSec 10
  if ($login.user.id -ne 'user-uat-cali-20260810') { throw 'Local UAT login did not map to the stable synthetic User.' }
  $headers['x-impulso-csrf'] = [string]$login.csrfToken
  $catalog = Invoke-RestMethod -Method Get -Uri "$baseUrl/api/product/catalog" -WebSession $webSession -TimeoutSec 10
  $uatImpulse = @($catalog.impulses | Where-Object { $_.id -eq 'impulse-uat-cali-20260810' })
  if ($uatImpulse.Count -ne 1 -or @($catalog.impulses | Where-Object { $_.name -eq 'Dato contra relato' }).Count -ne 0) {
    throw 'Catalog membership isolation failed.'
  }
  $selectBody = '{"action":"select","impulseId":"impulse-uat-cali-20260810"}'
  $null = Invoke-RestMethod -Method Post -Uri "$baseUrl/api/product/catalog" -WebSession $webSession -Headers $headers -ContentType 'application/json' -Body $selectBody -TimeoutSec 10
  $state = Invoke-RestMethod -Method Get -Uri "$baseUrl/api/profile-anamnesis" -WebSession $webSession -TimeoutSec 10
  $root = Invoke-WebRequest -UseBasicParsing -Method Get -Uri $baseUrl -TimeoutSec 10

  if ($health.ok -ne $true -or $health.environment.persistence -ne 'postgres') {
    throw 'Alpha health did not confirm PostgreSQL authority.'
  }
  if ($state.environment.contextLabel -ne 'UAT-CALI-20260810') {
    throw 'The active application actor is not the authorized UAT context.'
  }
  if (@($state.profiles).Count -ne 1 -or $state.profiles[0].name -ne 'UAT-CALI-20260810') {
    throw 'The UAT actor must expose exactly the prepared synthetic profile.'
  }
  if ($state.projection.profile.tenantId -ne 'UAT-CALI-20260810' -or
      $state.projection.profile.ownerUserId -ne 'UAT-CALI-20260810-owner') {
    throw 'The prepared profile is outside the authorized UAT tenant/user scope.'
  }
  if ([int]$root.StatusCode -ne 200) {
    throw 'The browser entry route is not available.'
  }

  $protectedSql = @"
WITH protected AS (
  SELECT document_json
  FROM profile_anamnesis_documents
  WHERE tenant_id = 'tenant-alpha-0-1-local'
)
SELECT jsonb_build_object(
  'profileName', document_json->'profiles'->0->>'name',
  'identityVersion', (document_json->'identityVersions'->0->>'version')::integer,
  'turns', jsonb_array_length(document_json->'turns'),
  'evidence', jsonb_array_length(document_json->'evidence'),
  'hypotheses', jsonb_array_length(document_json->'hypotheses'),
  'gaps', jsonb_array_length(document_json->'gaps'),
  'activeContradictions', (
    SELECT count(*)
    FROM jsonb_array_elements(document_json->'contradictions') AS contradiction
    WHERE contradiction->>'status' = 'active'
  ),
  'identityHash', document_json->'identityVersions'->0->>'identityHash',
  'updatedAt', document_json->'profiles'->0->>'updatedAt'
)::text
FROM protected;
"@
  $protectedJson = (& docker exec $settings.ContainerName psql -U $settings.DatabaseUser -d $settings.DatabaseName -t -A -v ON_ERROR_STOP=1 -c $protectedSql)
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($protectedJson)) {
    throw 'The protected Alpha profile could not be verified read-only.'
  }
  $protected = $protectedJson | ConvertFrom-Json
  $expected = [ordered]@{
    profileName = 'Dato contra relato'
    identityVersion = 1
    turns = 3
    evidence = 8
    hypotheses = 8
    gaps = 11
    activeContradictions = 0
    identityHash = 'b3b836cd41b3f8642036ff2ff8650e0239efa7b6fa99d81d2c3120cec6b84910'
    updatedAt = '2026-08-06T01:58:34.434Z'
  }
  foreach ($key in $expected.Keys) {
    if ([string]$protected.$key -ne [string]$expected[$key]) {
      throw "Protected Alpha profile invariant failed: $key"
    }
  }

  [ordered]@{
    ok = $true
    context = $state.environment.contextLabel
    profile = $state.projection.profile.name
    profileId = $state.projection.profile.id
    profileStatus = $state.projection.profile.status
    persistence = $health.environment.persistence
    url = $baseUrl
    protectedProfile = $protected
    authMode = 'local-uat-emulated'
    firebase = $auth.providers.firebase.mode
    drive = $auth.providers.drive.mode
    impulse = $uatImpulse[0].id
    checks = 16
    mutations = 0
  } | ConvertTo-Json -Depth 4
  exit 0
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
