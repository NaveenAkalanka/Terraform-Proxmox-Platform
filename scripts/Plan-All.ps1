<#
.SYNOPSIS
    Sanitized showcase copy. Not connected to real infrastructure.

    Plans every stack (or a filtered set) from the PC and prints one summary table.

.DESCRIPTION
    Read-only: the PC uses the readonly Proxmox token, and no plan file is written
    (no -out), so nothing that could hold secrets is saved.

    Plans the code in THIS working copy. For staging and prod that is main's version of
    their files: after an unpromoted change it differs from what the staging/prod branches
    run. The nightly drift pipelines check the branches themselves.

    For each stack: init, then plan with -detailed-exitcode.
    Result: "no changes", "CHANGES" or "ERROR", with the add / change / destroy counts,
    plus "forget" (a removed block: "will no longer be managed") and "replace"
    ("must be replaced"), which the counts alone hide.

    Full output of stacks with CHANGES or ERROR is kept in a log folder under %TEMP%
    (path printed at the end). Delete it when done. Stacks with no changes leave no log.

    The */vms stacks are skipped ("CI only"): the read-only token can't read VM disk details
    or list snippets, which need write rights. A PC plan of those stacks fails (VM disks) or shows a fake create (snippets).
    Their plans live in the pipeline. -IncludeVms tries them anyway.

.PARAMETER Environment
    Only these environments, e.g. -Env dev,mgmt (alias of -Environment)

.PARAMETER Stack
    Only these stack types, e.g. -Stack lxc

.PARAMETER IncludeVms
    Also plan the */vms stacks (see above: errors or fake creates are expected).

.EXAMPLE
    .\load-env.ps1
    .\scripts\Plan-All.ps1
    .\scripts\Plan-All.ps1 -Env staging,prod

.NOTES
    Exit code: 0 = all no changes, 2 = changes somewhere, 1 = an error somewhere.
    Works in Windows PowerShell 5.1 and PowerShell 7.
#>
[CmdletBinding()]
param(
    [Alias('Env')]
    [string[]]$Environment,
    [string[]]$Stack,
    [switch]$IncludeVms
)

# Native commands write progress to stderr; don't let PowerShell 5.1 turn that into errors.
$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $PSScriptRoot

if (-not $env:TF_HTTP_PASSWORD -or -not $env:TF_VAR_proxmox_api_token) {
    Write-Host 'Credentials not loaded. Run .\load-env.ps1 first.' -ForegroundColor Red
    exit 1
}
if (-not (Get-Command terraform -ErrorAction SilentlyContinue)) {
    Write-Host 'terraform not found on PATH.' -ForegroundColor Red
    exit 1
}

$env:TF_IN_AUTOMATION = '1'
$env:TF_INPUT = '0'

$stacks = Get-ChildItem (Join-Path $repo 'environments') -Directory |
    ForEach-Object { Get-ChildItem $_.FullName -Directory } |
    Where-Object { Test-Path (Join-Path $_.FullName '_backend.tf') } |
    Where-Object { -not $Environment -or $Environment -contains $_.Parent.Name } |
    Where-Object { -not $Stack -or $Stack -contains $_.Name }

if (-not $stacks) {
    Write-Host 'No stacks match the filter.' -ForegroundColor Yellow
    exit 1
}

$logDir = Join-Path $env:TEMP ("plan-all-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force $logDir | Out-Null
$keptLogs = 0

function Get-Count([string]$Text, [string]$Pattern) {
    $m = [regex]::Match($Text, $Pattern)
    if ($m.Success) { return [int]$m.Groups[1].Value }
    return 0
}

$rows = foreach ($s in $stacks) {
    $name = "$($s.Parent.Name)/$($s.Name)"
    if ($s.Name -eq 'vms' -and -not $IncludeVms) {
        [pscustomobject]@{
            Stack = $name; Result = 'CI only'; Add = ''; Change = ''; Destroy = ''
            Forget = ''; Replace = ''; Sec = 0
            Note = 'read-only token cannot read VM disks/snippets: see the pipeline plan'
        }
        continue
    }
    Write-Host "== $name" -ForegroundColor Cyan
    $timer = [Diagnostics.Stopwatch]::StartNew()

    $initOut = & terraform "-chdir=$($s.FullName)" init -reconfigure -input=false -no-color 2>&1 |
        ForEach-Object { "$_" }
    $initCode = $LASTEXITCODE

    if ($initCode -ne 0) {
        $planOut = @()
        $code = 1
    }
    else {
        $planOut = & terraform "-chdir=$($s.FullName)" plan -input=false -no-color -detailed-exitcode 2>&1 |
            ForEach-Object { "$_" }
        $code = $LASTEXITCODE
    }
    $timer.Stop()

    $text = (@($initOut) + @($planOut)) -join "`n"
    $result = switch ($code) { 0 { 'no changes' } 2 { 'CHANGES' } default { 'ERROR' } }

    $hint = ''
    if ($code -eq 1) {
        if ($text -match 'Error acquiring the state lock') { $hint = 'state locked (pipeline running?)' }
        elseif ($text -match 'Permission check failed \(([^)]+)\)') { $hint = "403: $($Matches[1])" }
        elseif ($initCode -ne 0) { $hint = 'init failed' }
        else { $hint = 'see log' }
    }

    if ($code -ne 0) {
        $file = Join-Path $logDir (($name -replace '/', '-') + '.log')
        Set-Content -LiteralPath $file -Value $text -Encoding UTF8
        $keptLogs++
    }

    [pscustomobject]@{
        Stack   = $name
        Result  = $result
        Add     = Get-Count $text '(\d+) to add'
        Change  = Get-Count $text '(\d+) to change'
        Destroy = Get-Count $text '(\d+) to destroy'
        Forget  = ([regex]::Matches($text, 'will no longer be managed by Terraform')).Count
        Replace = ([regex]::Matches($text, 'must be replaced')).Count
        Sec     = [int]$timer.Elapsed.TotalSeconds
        Note    = $hint
    }
}

Write-Host "`nSummary" -ForegroundColor Cyan
$rows | Format-Table -AutoSize | Out-String -Width 4096 | Write-Host

if ($keptLogs -gt 0) {
    Write-Host "Logs of stacks with changes or errors: $logDir" -ForegroundColor Yellow
    Write-Host "Delete when done: Remove-Item -Recurse '$logDir'"
}
else {
    Remove-Item -Recurse -Force $logDir
}

if ($rows | Where-Object Result -eq 'ERROR') { exit 1 }
if ($rows | Where-Object Result -eq 'CHANGES') {
    if ($rows | Where-Object { $_.Destroy -gt 0 -or $_.Replace -gt 0 }) {
        Write-Host 'A plan DESTROYS or REPLACES something: read its log before doing anything.' -ForegroundColor Red
    }
    exit 2
}
Write-Host 'Every planned stack: no changes. (CI only = check the pipeline.)' -ForegroundColor Green
exit 0