<#
.SYNOPSIS
    Sanitized showcase copy. Not connected to real infrastructure.

    Shows which module, provider and Terraform versions every stack and template uses,
    and whether a module pin is behind the latest release in the GitLab registry.

.DESCRIPTION
    Read-only. Prints no secrets.
    - Module pins: every `module` block whose source is gitlab.com/example-org/<name>/proxmox,
      in environments\**\*.tf and Documentation\Templates\**.
    - Latest module versions: GitLab Terraform module registry, read with $env:TF_TOKEN_gitlab_com
      (the module deploy token from .env). Without it, the "Latest" column stays empty.
    - Provider version: each stack's .terraform.lock.hcl.
    - required_version: each stack's _versions.tf.

.PARAMETER FailIfBehind
    Exit with code 1 if any pin is behind the latest release (for CI or a scheduled check).

.EXAMPLE
    .\load-env.ps1
    .\scripts\Check-Versions.ps1

.NOTES
    Works in Windows PowerShell 5.1 and PowerShell 7. Run from anywhere: paths are relative to the repo.
#>
[CmdletBinding()]
param(
    [switch]$FailIfBehind
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$registry = 'https://gitlab.com/api/v4/packages/terraform/modules/v1/example-org'

function Get-RelativePath([string]$Path) {
    return $Path.Substring($repo.Length).TrimStart('\', '/')
}

function ConvertTo-Version([string]$Text) {
    # "1.2.1" -> [version]; anything else -> $null
    $v = $null
    if ([version]::TryParse($Text, [ref]$v)) { return $v }
    return $null
}

# --- 1. Module pins in stacks and templates ---------------------------------

$pattern = 'module\s+"(?<block>[^"]+)"\s*\{[^}]*?source\s*=\s*"gitlab\.com/example-org/(?<module>[a-z0-9-]+)/proxmox"[^}]*?version\s*=\s*"(?<version>[^"]+)"'

$files = @()
$files += Get-ChildItem (Join-Path $repo 'environments') -Recurse -File -Filter *.tf |
    Where-Object { $_.FullName -notmatch '[\\/]\.terraform[\\/]' }
$templates = Join-Path $repo 'Documentation\Templates'
if (Test-Path $templates) {
    $files += Get-ChildItem $templates -Recurse -File
}

$pins = foreach ($f in $files) {
    $text = Get-Content -Raw -LiteralPath $f.FullName
    if (-not $text) { continue }
    foreach ($m in [regex]::Matches($text, $pattern)) {
        [pscustomobject]@{
            File    = Get-RelativePath $f.FullName
            Block   = $m.Groups['block'].Value
            Module  = $m.Groups['module'].Value
            Pinned  = $m.Groups['version'].Value
        }
    }
}

# --- 2. Latest release per module from the registry -------------------------

$latest = @{}
$modules = $pins | Select-Object -ExpandProperty Module -Unique
if ($env:TF_TOKEN_gitlab_com) {
    $headers = @{ Authorization = "Bearer $env:TF_TOKEN_gitlab_com" }
    foreach ($mod in $modules) {
        try {
            $resp = Invoke-RestMethod -Uri "$registry/$mod/proxmox/versions" -Headers $headers
            $versions = $resp.modules[0].versions |
                ForEach-Object { ConvertTo-Version $_.version } |
                Where-Object { $_ }
            $latest[$mod] = ($versions | Sort-Object -Descending | Select-Object -First 1)
        }
        catch {
            Write-Warning "Registry lookup for '$mod' failed: $($_.Exception.Message)"
        }
    }
}
else {
    Write-Warning 'TF_TOKEN_gitlab_com is not set (run .\load-env.ps1): latest versions are not checked.'
}

# --- 3. Compare -------------------------------------------------------------

$behind = 0
$rows = foreach ($p in $pins) {
    $pinned = ConvertTo-Version $p.Pinned
    $newest = $latest[$p.Module]
    $status = if (-not $newest) { '?' }
              elseif (-not $pinned) { 'not exact' }
              elseif ($pinned -lt $newest) { 'BEHIND' }
              elseif ($pinned -gt $newest) { 'AHEAD?' }
              else { 'ok' }
    if ($status -eq 'BEHIND') { $behind++ }
    [pscustomobject]@{
        Status = $status
        Module = $p.Module
        Pinned = $p.Pinned
        Latest = if ($newest) { $newest.ToString() } else { '' }
        Block  = $p.Block
        File   = $p.File
    }
}

Write-Host "`nModule pins" -ForegroundColor Cyan
$rows | Sort-Object Module, File | Format-Table -AutoSize | Out-String -Width 4096 | Write-Host

# --- 4. Stacks: provider and required_version -------------------------------

$stacks = Get-ChildItem (Join-Path $repo 'environments') -Directory |
    ForEach-Object { Get-ChildItem $_.FullName -Directory } |
    Where-Object { Test-Path (Join-Path $_.FullName '_backend.tf') }

$stackRows = foreach ($s in $stacks) {
    $lock = Join-Path $s.FullName '.terraform.lock.hcl'
    $provider = ''
    if (Test-Path $lock) {
        $m = [regex]::Match((Get-Content -Raw $lock), 'provider\s+"registry\.terraform\.io/bpg/proxmox"\s*\{\s*version\s*=\s*"([^"]+)"')
        if ($m.Success) { $provider = $m.Groups[1].Value }
    }
    $required = ''
    $versionsFile = Join-Path $s.FullName '_versions.tf'
    if (Test-Path $versionsFile) {
        $m = [regex]::Match((Get-Content -Raw $versionsFile), 'required_version\s*=\s*"([^"]+)"')
        if ($m.Success) { $required = $m.Groups[1].Value }
    }
    [pscustomobject]@{
        Stack             = Get-RelativePath $s.FullName
        'bpg/proxmox'     = $provider
        'required_version' = $required
    }
}

Write-Host 'Stacks' -ForegroundColor Cyan
$stackRows | Format-Table -AutoSize | Out-String -Width 4096 | Write-Host

$providers = $stackRows | Select-Object -ExpandProperty 'bpg/proxmox' -Unique | Where-Object { $_ }
if (@($providers).Count -gt 1) {
    Write-Warning "Stacks use different provider versions: $($providers -join ', ')"
}

# --- 5. Local tools ---------------------------------------------------------

Write-Host 'This PC' -ForegroundColor Cyan
try {
    $tf = (terraform version -json | ConvertFrom-Json).terraform_version
    Write-Host "  terraform $tf"
}
catch { Write-Warning 'terraform not found on PATH' }

# --- Summary ----------------------------------------------------------------

Write-Host ''
if ($behind -gt 0) {
    Write-Host "$behind pin(s) behind the latest release. Upgrade path: runbook-module-release.md, section C." -ForegroundColor Yellow
    if ($FailIfBehind) { exit 1 }
}
elseif ($latest.Count -gt 0) {
    Write-Host 'All module pins are on the latest release.' -ForegroundColor Green
}
