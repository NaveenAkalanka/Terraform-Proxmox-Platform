<#
.SYNOPSIS
    Sanitized showcase copy. Not connected to real infrastructure.

    Pre-push check: runs the same lint checks as the CI lint stage, plus repo
    consistency checks that CI doesn't do. Read-only.

.DESCRIPTION
    Same as CI (same commands and flags as .gitlab-ci.yml):
      fmt        terraform fmt -check -recursive -diff
      tflint     tflint --recursive --config .tflint.hcl --format compact --minimum-failure-severity=warning
      gitleaks   gitleaks git . --redact (all local commits, incl. unpushed)
    Extra:
      staged-secrets  gitleaks on staged, not yet committed changes
      no-secret-files no .env / *.tfvars / *.tfstate / plan files staged or tracked
      conflicts       no merge conflict markers in tracked files (examples inside Markdown code blocks are fine)
      backend         every stack's _backend.tf uses the state named after its folder (the CI guard)
      ci-jobs         every stack has its plan and apply job in .gitlab-ci.yml
      env-tags        machines in environments\<env>\ only carry <env>'s environment tag

    A missing tool is reported as SKIP, not as a failure.

.PARAMETER Fast
    Skip tflint and the full-history gitleaks scan (the slow parts).

.EXAMPLE
    .\scripts\Check-Repo.ps1

.NOTES
    Exit code 1 if any check FAILs. Works in Windows PowerShell 5.1 and PowerShell 7.
#>
[CmdletBinding()]
param(
    [switch]$Fast
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$results = New-Object System.Collections.Generic.List[object]

function Add-Result([string]$Check, [string]$Result, [string]$Detail) {
    $results.Add([pscustomobject]@{ Check = $Check; Result = $Result; Detail = $Detail })
}

function Test-Tool([string]$Name) {
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

# Pool / environment tag for each environment folder
$envTag = @{ dev = 'dev'; staging = 'stage'; prod = 'prod'; mgmt = 'mgmt' }
$allEnvTags = @('dev', 'stage', 'prod', 'mgmt')

Push-Location $repo
try {
    # --- fmt (same as CI) ----------------------------------------------------
    if (Test-Tool terraform) {
        Write-Host '== fmt' -ForegroundColor Cyan
        terraform fmt -check -recursive -diff
        if ($LASTEXITCODE -eq 0) { Add-Result 'fmt' 'PASS' '' }
        else { Add-Result 'fmt' 'FAIL' 'run: terraform fmt -recursive' }
    }
    else { Add-Result 'fmt' 'SKIP' 'terraform not on PATH' }

    # --- tflint (same as CI) -------------------------------------------------
    if ($Fast) { Add-Result 'tflint' 'SKIP' '-Fast' }
    elseif (Test-Tool tflint) {
        Write-Host '== tflint' -ForegroundColor Cyan
        tflint --recursive --config "$repo\.tflint.hcl" --format compact --minimum-failure-severity=warning
        if ($LASTEXITCODE -eq 0) { Add-Result 'tflint' 'PASS' '' }
        else { Add-Result 'tflint' 'FAIL' 'see findings above (runbook-ci-quality-gates.md)' }
    }
    else { Add-Result 'tflint' 'SKIP' 'tflint not on PATH' }

    # --- gitleaks (same as CI, plus staged changes) ----------------------------
    if (Test-Tool gitleaks) {
        if ($Fast) { Add-Result 'gitleaks' 'SKIP' '-Fast' }
        else {
            Write-Host '== gitleaks (all local commits)' -ForegroundColor Cyan
            gitleaks git . --redact --no-banner
            if ($LASTEXITCODE -eq 0) { Add-Result 'gitleaks' 'PASS' '' }
            else { Add-Result 'gitleaks' 'FAIL' 'a secret in a commit: do NOT push (runbook-ci-quality-gates.md)' }
        }

        Write-Host '== gitleaks (staged changes)' -ForegroundColor Cyan
        gitleaks git . --pre-commit --staged --redact --no-banner
        if ($LASTEXITCODE -eq 0) { Add-Result 'staged-secrets' 'PASS' '' }
        else { Add-Result 'staged-secrets' 'FAIL' 'a secret in staged changes: git restore --staged <file>' }
    }
    else {
        Add-Result 'gitleaks' 'SKIP' 'gitleaks not on PATH'
        Add-Result 'staged-secrets' 'SKIP' 'gitleaks not on PATH'
    }

    # --- secret-bearing files staged or tracked --------------------------------
    $secretPattern = '(^|/)\.env$|\.tfvars$|\.tfstate(\.backup)?$|\.tfplan$|plan\.cache$'
    $tracked = @(git ls-files) + @(git diff --cached --name-only)
    $bad = $tracked | Where-Object { $_ -match $secretPattern -and $_ -notmatch '\.example\.tfvars$' } | Sort-Object -Unique
    if ($bad) { Add-Result 'no-secret-files' 'FAIL' ($bad -join ', ') }
    else { Add-Result 'no-secret-files' 'PASS' '' }

    # --- merge conflict markers ------------------------------------------------
    # Markdown files may show markers as an example inside a ``` code block: those don't count.
    $markers = @(git grep -n -E '^(<<<<<<<|>>>>>>>)( |$)' 2>$null) | Where-Object {
        $parts = $_ -split ':', 3
        if ($parts[0] -notmatch '\.md$') { return $true }
        $before = Get-Content -LiteralPath (Join-Path $repo $parts[0]) -TotalCount ([int]$parts[1] - 1)
        $fences = @($before | Where-Object { $_ -match '^\s*```' }).Count
        return ($fences % 2 -eq 0)    # even number of fences before it = outside a code block
    }
    if ($markers) { Add-Result 'conflicts' 'FAIL' (($markers | Select-Object -First 5) -join '; ') }
    else { Add-Result 'conflicts' 'PASS' '' }

    # --- stacks: backend guard and CI jobs ---------------------------------------
    $ci = Get-Content -Raw (Join-Path $repo '.gitlab-ci.yml')
    $stacks = Get-ChildItem (Join-Path $repo 'environments') -Directory |
        ForEach-Object { Get-ChildItem $_.FullName -Directory } |
        Where-Object { Test-Path (Join-Path $_.FullName '_backend.tf') }

    $backendBad = @()
    $ciBad = @()
    foreach ($s in $stacks) {
        $envName = $s.Parent.Name
        $stateName = "$envName-$($s.Name)"
        $backend = Get-Content -Raw (Join-Path $s.FullName '_backend.tf')
        if ($backend -notmatch [regex]::Escape("/terraform/state/$stateName`"")) {
            $backendBad += "environments/$envName/$($s.Name) (expected state $stateName)"
        }
        $root = [regex]::Escape("TF_ROOT: environments/$envName/$($s.Name),")
        $jobs = [regex]::Matches($ci, $root).Count
        if ($jobs -ne 2) {
            $ciBad += "environments/$envName/$($s.Name) ($jobs job(s), expected 2: runbook-new-stack.md)"
        }
    }
    if ($backendBad) { Add-Result 'backend' 'FAIL' ($backendBad -join '; ') }
    else { Add-Result 'backend' 'PASS' "$(@($stacks).Count) stacks" }
    if ($ciBad) { Add-Result 'ci-jobs' 'FAIL' ($ciBad -join '; ') }
    else { Add-Result 'ci-jobs' 'PASS' "$(@($stacks).Count) stacks" }

    # --- environment tags match the folder ----------------------------------------
    $tagBad = @()
    foreach ($envDir in Get-ChildItem (Join-Path $repo 'environments') -Directory) {
        $expected = $envTag[$envDir.Name]
        if (-not $expected) { continue }
        $tfFiles = Get-ChildItem $envDir.FullName -Recurse -File -Filter *.tf |
            Where-Object { $_.FullName -notmatch '[\\/]\.terraform[\\/]' }
        foreach ($f in $tfFiles) {
            $text = Get-Content -Raw -LiteralPath $f.FullName
            if (-not $text) { continue }
            foreach ($m in [regex]::Matches($text, 'tags\s*=\s*\[([^\]]*)\]')) {
                $found = [regex]::Matches($m.Groups[1].Value, '"([^"]+)"') | ForEach-Object { $_.Groups[1].Value }
                $wrong = $found | Where-Object { $allEnvTags -contains $_ -and $_ -ne $expected }
                foreach ($w in $wrong) {
                    $rel = $f.FullName.Substring($repo.Length).TrimStart('\', '/')
                    $tagBad += "$rel has tag '$w' (folder $($envDir.Name) needs '$expected')"
                }
            }
        }
    }
    if ($tagBad) { Add-Result 'env-tags' 'FAIL' ($tagBad -join '; ') }
    else { Add-Result 'env-tags' 'PASS' '' }
}
finally {
    Pop-Location
}

# --- Summary --------------------------------------------------------------------
Write-Host "`nSummary" -ForegroundColor Cyan
$results | Format-Table -AutoSize -Wrap | Out-String -Width 4096 | Write-Host

$failed = @($results | Where-Object Result -eq 'FAIL').Count
if ($failed -gt 0) {
    Write-Host "$failed check(s) failed. Fix before pushing." -ForegroundColor Red
    exit 1
}
Write-Host 'All checks passed (SKIP = tool not installed or -Fast).' -ForegroundColor Green
