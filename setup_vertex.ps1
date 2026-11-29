# setup_vertex.ps1 - point the router at a GCP project/account for Gemini-only Vertex AI (ADC).
#
# Default run is READ-ONLY: it checks and tells you what to do. Add -Apply to make changes;
# every change that touches the cloud project asks for confirmation first.
#
#   .\setup_vertex.ps1                                   # check the project in .env
#   .\setup_vertex.ps1 -ProjectId my-proj                # check another project
#   .\setup_vertex.ps1 -ProjectId my-proj -Apply         # switch router + gcloud + ADC to it
#   .\setup_vertex.ps1 -Account me@x.com -ProjectId my-proj -Apply   # switch account too
#
# Never prints tokens or keys. Never links billing or creates projects - it gives you the Console link.
param(
  [string]$ProjectId,
  [string]$Account,
  [string]$Region,
  [string]$Model = "google/gemini-3.5-flash",
  [switch]$Apply
)
$ErrorActionPreference = "Continue"
# Windows PowerShell 5.1 sends "Expect: 100-continue" on POST; Google answers 417.
[System.Net.ServicePointManager]::Expect100Continue = $false

$RouterDir = $PSScriptRoot
$EnvFile   = Join-Path $RouterDir ".env"
$Required  = "aiplatform.googleapis.com"

function Step($m) { Write-Host "`n== $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "[OK]   $m" -ForegroundColor Green }
function Warn($m) { Write-Host "[WARN] $m" -ForegroundColor Yellow }
function Bad($m)  { Write-Host "[FAIL] $m" -ForegroundColor Red }
function Info($m) { Write-Host "       $m" }
function Ask($q)  { (Read-Host "$q [y/N]") -match '^(y|yes)$' }

function Read-EnvFile {
  $map = [ordered]@{}
  if (Test-Path $EnvFile) {
    foreach ($line in Get-Content $EnvFile) {
      if ($line -match '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') { $map[$matches[1]] = $matches[2].Trim().Trim('"') }
    }
  }
  return $map
}

function Write-EnvFile($updates) {
  # Rewrites only the given keys, keeps every other line. UTF-8 without BOM (python-dotenv reads a BOM as part of the first key).
  $lines = @(); if (Test-Path $EnvFile) { $lines = @(Get-Content $EnvFile); Copy-Item $EnvFile "$EnvFile.bak" -Force }
  foreach ($k in $updates.Keys) {
    $hit = $false
    for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match "^\s*$k\s*=") { $lines[$i] = "$k=$($updates[$k])"; $hit = $true } }
    if (-not $hit) { $lines += "$k=$($updates[$k])" }
  }
  [System.IO.File]::WriteAllLines($EnvFile, [string[]]$lines, (New-Object System.Text.UTF8Encoding($false)))
}

function Get-AdcToken { (gcloud auth application-default print-access-token 2>$null) }

function Get-TokenEmail($tok) {
  # Token goes in the POST body to Google's own tokeninfo endpoint, never in a URL or on screen.
  try { (Invoke-RestMethod -Method Post -Uri "https://oauth2.googleapis.com/tokeninfo" -Body @{ access_token = $tok }).email } catch { $null }
}

# ---------------------------------------------------------------------------
Step "1. gcloud"
if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
  Bad "gcloud not found. Install: https://cloud.google.com/sdk/docs/install"; exit 1
}
Ok "gcloud found"

$envMap = Read-EnvFile
if (-not $ProjectId) { $ProjectId = $envMap["GCP_PROJECT_ID"] }
if (-not $ProjectId) { $ProjectId = (gcloud config get-value project 2>$null) }
if (-not $Region)    { $Region = $envMap["GCP_REGION"] }
if (-not $Region)    { $Region = "global" }
if (-not $ProjectId) { Bad "No project. Pass -ProjectId <id> (list yours: gcloud projects list)"; exit 1 }
Info "target project: $ProjectId | region: $Region | mode: $(if ($Apply) { 'APPLY' } else { 'read-only' })"

# ---------------------------------------------------------------------------
Step "2. account (gcloud CLI login)"
$active = (gcloud auth list --filter=status:ACTIVE --format="value(account)" 2>$null)
$known  = @(gcloud auth list --format="value(account)" 2>$null)
if (-not $Account) { $Account = $active }
if (-not $Account) {
  Bad "No logged-in account."
  if ($Apply) { gcloud auth login; $Account = (gcloud auth list --filter=status:ACTIVE --format="value(account)" 2>$null) }
  else { Info "Run with -Apply, or: gcloud auth login"; exit 1 }
}
$accountChanged = ($Account -ne $active)
if (-not $accountChanged) { Ok "active account: $Account" }
elseif ($known -contains $Account) {
  if ($Apply) { gcloud config set account $Account 2>&1 | Out-Null; Ok "switched gcloud to $Account" }
  else { Warn "active account is '$active', want '$Account'. Re-run with -Apply." }
} else {
  if ($Apply) { Info "Opening browser login for $Account ..."; gcloud auth login $Account; Ok "logged in as $Account" }
  else { Warn "'$Account' is not logged in on this machine. Re-run with -Apply to open the login." }
}

# ---------------------------------------------------------------------------
Step "3. ADC (the identity the router actually uses)"
$tok = Get-AdcToken
$adcEmail = if ($tok) { Get-TokenEmail $tok } else { $null }
$needAdcLogin = (-not $tok) -or ($adcEmail -and $adcEmail -ne $Account) -or ($accountChanged -and -not $adcEmail)
if (-not $needAdcLogin) { Ok "ADC present$(if ($adcEmail) { " for $adcEmail" } else { ' (account not readable from token)' })" }
else {
  if (-not $tok) { Warn "ADC missing." } else { Warn "ADC belongs to '$adcEmail', want '$Account'." }
  if ($Apply) {
    Info "Opening browser: sign in as $Account ..."
    gcloud auth application-default login
    $tok = Get-AdcToken
    if ($tok) { Ok "ADC refreshed$(if ($e = Get-TokenEmail $tok) { " for $e" })" } else { Bad "ADC login did not complete"; exit 1 }
  } else { Info "Fix: re-run with -Apply, or: gcloud auth application-default login" }
}

# ---------------------------------------------------------------------------
Step "4. project access"
$desc = (gcloud projects describe $ProjectId --format="value(projectId,name,lifecycleState)" 2>$null)
if (-not $desc) {
  Bad "Project '$ProjectId' not found or $Account has no access."
  Info "Projects visible to ${Account}:"
  gcloud projects list --format="table(projectId,name)" 2>$null | ForEach-Object { Info $_ }
  Info "New project: https://console.cloud.google.com/projectcreate"
  exit 1
}
Ok "project: $desc"
$cur = (gcloud config get-value project 2>$null)
if ($cur -ne $ProjectId) {
  if ($Apply) { gcloud config set project $ProjectId 2>&1 | Out-Null; Ok "gcloud default project -> $ProjectId" }
  else { Warn "gcloud default project is '$cur'. -Apply sets it to $ProjectId." }
} else { Ok "gcloud default project = $ProjectId" }
if ($Apply) {
  gcloud auth application-default set-quota-project $ProjectId 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { Ok "ADC quota project -> $ProjectId" } else { Bad "could not set ADC quota project (needs serviceusage.services.use on the project)" }
} else {
  $adcPath = Join-Path $env:APPDATA "gcloud\application_default_credentials.json"
  $qp = if (Test-Path $adcPath) { (Get-Content $adcPath -Raw | ConvertFrom-Json).quota_project_id } else { $null }
  if ($qp -eq $ProjectId) { Ok "ADC quota project = $ProjectId" } else { Warn "ADC quota project is '$qp'. -Apply sets it to $ProjectId." }
}

# ---------------------------------------------------------------------------
Step "5. billing"
$bill = (gcloud billing projects describe $ProjectId --format="value(billingEnabled,billingAccountName)" 2>$null)
if ($bill -match '^True') { Ok "billing enabled ($(($bill -split '\s+')[1]))" }
else {
  Bad "billing not enabled or not readable."
  Info "Link a billing account (the trial credit lives on it) - this script never does it for you:"
  Info "https://console.cloud.google.com/billing/linkedaccount?project=$ProjectId"
}

# ---------------------------------------------------------------------------
Step "6. APIs"
$enabled = @(gcloud services list --enabled --project $ProjectId --format="value(config.name)" 2>$null)
if ($enabled -contains $Required) { Ok "$Required (Vertex AI) enabled" }
else {
  Bad "$Required (Vertex AI) is NOT enabled - the router cannot work without it."
  Info "What it does: Vertex AI generateContent / embeddings. Billed per token against this project's billing account."
  Info "Console: https://console.cloud.google.com/apis/library/$Required`?project=$ProjectId"
  if ($Apply -and (Ask "Enable $Required on $ProjectId now?")) {
    gcloud services enable $Required --project $ProjectId
    if ($LASTEXITCODE -eq 0) { Ok "enabled $Required (can take ~1 min to propagate)" } else { Bad "enable failed (needs serviceusage.services.enable)" }
  }
}
# AI Studio Gemini API: billed separately, NOT covered by Vertex trial credit.
if ($enabled -contains "generativelanguage.googleapis.com") {
  Warn "generativelanguage.googleapis.com (AI Studio Gemini API) is enabled - off-path, not covered by Vertex credit."
  Info "Disabling breaks anything else using AI Studio keys on this project."
  if ($Apply -and (Ask "Disable generativelanguage.googleapis.com on $ProjectId?")) {
    gcloud services disable generativelanguage.googleapis.com --project $ProjectId --quiet; Ok "disabled"
  }
} else { Ok "AI Studio Gemini API not enabled (good: no off-credit Gemini path)" }
$flag = "discoveryengine|dialogflow|speech|texttospeech|translate|vision|videointelligence|documentai|maps-backend|places|geocoding|compute|container|run\.|cloudfunctions|dataflow|dataproc|composer|sqladmin|spanner|bigtable|redis"
$hits = @($enabled | Where-Object { $_ -match $flag })
if ($hits.Count) { $hits | ForEach-Object { Warn "review by hand (can incur cost if used): $_" } }

# ---------------------------------------------------------------------------
Step "7. permission check (can $Account call Vertex on this project?)"
if ($tok) {
  try {
    $perm = Invoke-RestMethod -Method Post -ContentType "application/json" -Headers @{ Authorization = "Bearer $tok" } `
      -Uri "https://cloudresourcemanager.googleapis.com/v1/projects/${ProjectId}:testIamPermissions" `
      -Body '{"permissions":["aiplatform.endpoints.predict"]}'
    if ($perm.permissions -contains "aiplatform.endpoints.predict") { Ok "aiplatform.endpoints.predict granted" }
    else { Bad "missing aiplatform.endpoints.predict - grant 'Vertex AI User': https://console.cloud.google.com/iam-admin/iam?project=$ProjectId" }
  } catch { Warn "permission check failed: $($_.Exception.Message)" }
} else { Warn "skipped (no ADC token)" }

# ---------------------------------------------------------------------------
Step "8. router .env"
$updates = [ordered]@{}
if ($envMap["GCP_PROJECT_ID"] -ne $ProjectId) { $updates["GCP_PROJECT_ID"] = $ProjectId }
if ($envMap["GCP_REGION"] -ne $Region)        { $updates["GCP_REGION"] = $Region }
$newKey = -not $envMap["PROXY_API_KEY"]
if ($newKey) {
  $bytes = New-Object byte[] 24; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $updates["PROXY_API_KEY"] = "sk-" + ([Convert]::ToBase64String($bytes) -replace '[+/=]', '')
}
if (-not $updates.Count) { Ok ".env already points at $ProjectId / $Region" }
elseif ($Apply) {
  Write-EnvFile $updates
  Ok ".env updated: $(($updates.Keys | Where-Object { $_ -ne 'PROXY_API_KEY' }) -join ', ') (backup: .env.bak)"
  if ($newKey) { Warn "new PROXY_API_KEY generated in .env - use it as the api_key of any OpenAI client pointed at this router" }
} else { Warn ".env would change: $(($updates.Keys | ForEach-Object { if ($_ -eq 'PROXY_API_KEY') { 'PROXY_API_KEY (new)' } else { "$_ -> $($updates[$_])" } }) -join ', ')" }

# ---------------------------------------------------------------------------
Step "9. smoke test (Vertex OpenAI-compat endpoint, $Model)"
if ($tok) {
  $apiHost = if ($Region -eq "global") { "aiplatform.googleapis.com" } else { "$Region-aiplatform.googleapis.com" }
  $uri  = "https://$apiHost/v1/projects/$ProjectId/locations/$Region/endpoints/openapi/chat/completions"
  $body = @{ model = $Model; messages = @(@{ role = "user"; content = "Reply with: VERTEX_OK" }) } | ConvertTo-Json -Depth 5
  try {
    $r = Invoke-RestMethod -Method Post -Uri $uri -Headers @{ Authorization = "Bearer $tok" } -ContentType "application/json" -Body $body
    Ok ("reply: " + $r.choices[0].message.content.Trim() + " | tokens: prompt $($r.usage.prompt_tokens), completion $($r.usage.completion_tokens), total $($r.usage.total_tokens)")
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    Bad "call failed (HTTP $code): $($_.Exception.Message)"
    if ($code -eq 404) { Info "Model not available on this project/region. Try -Model google/gemini-3.5-flash" }
    if ($code -eq 403) { Info "Check step 6 (API) and step 7 (permission); a fresh enable can take a minute." }
  }
} else { Warn "skipped (no ADC token)" }

# ---------------------------------------------------------------------------
Step "10. running router (127.0.0.1:8000)"
try {
  $h = Invoke-RestMethod "http://127.0.0.1:8000/health" -TimeoutSec 3
  if ($h.project -eq $ProjectId -and $h.region -eq $Region) { Ok "router is serving $ProjectId / $Region" }
  else { Warn "router is serving $($h.project) / $($h.region) - restart it to pick up .env:  python -m uvicorn main:app --host 127.0.0.1 --port 8000" }
} catch { Info "router not running. Start it from ${RouterDir}:  python -m uvicorn main:app --host 127.0.0.1 --port 8000" }

Step "Done"
Info "Credit balance is not visible via gcloud: Console > Billing > Credits."
Info "Budget alert: https://console.cloud.google.com/billing/budgets"
if (-not $Apply) { Info "This was read-only. Re-run with -Apply to make the changes flagged above." }
