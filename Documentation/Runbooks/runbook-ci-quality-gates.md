# Runbook: CI Quality Gates (fmt, tflint, gitleaks)

What each gate checks, what to do when one fails, how to handle a secret finding, and how to install or upgrade the tools.

**Background:** `task-22-ci-quality-gates.md`
**Tool versions:** `runbook-version-management.md`, section 1

---

## 1. The gates

| Gate | `pve-01` | Module repos | Checks |
|---|---|---|---|
| `fmt` | stage `lint` | stage `check` | `terraform fmt -check -recursive -diff`: formatting |
| `tflint` | stage `lint`, preset `recommended` | stage `check`, preset `all` | code that works but is wrong or sloppy (unused declarations, deprecated syntax, missing types/descriptions) |
| `gitleaks` | stage `lint` | stage `check` | secrets in **any commit of the history** |
| Trivy | not in CI (manual on the PC) | not in CI | insecure cloud/Kubernetes settings: almost no Proxmox rules, see section 6 |

Where they sit:
- **`pve-01`:** stage `lint` runs **first**, on **every branch** (no `only:`). A failure stops the pipeline before any `validate` or `plan`.
- **Module repos:** in stage `check` with `validate` and `test`. A failure on a tag pipeline means `publish` doesn't run: **nothing is released**.

Each gate was proven by a drill (a deliberate failure on a throwaway branch), not only by a green run.

---

## 2. Run them on the PC before pushing

```powershell
cd C:\src\pve-01
terraform fmt -check -recursive
tflint --recursive --config "$PWD\.tflint.hcl" --format compact
gitleaks git . --redact --no-banner --log-opts="-5"
```

In a module repo: `terraform fmt -check -recursive`, `tflint --format compact`, `gitleaks git . --redact --no-banner --log-opts="-5"`.

No output from `fmt` and `tflint` = clean. `gitleaks` ends with `no leaks found`. `--log-opts="-5"` checks the last 5 commits (quick). Without it, the whole history (what CI does).

---

## 3. `fmt` failed

The job log shows a diff: `-` how it is, `+` how it should be.

```powershell
terraform fmt -recursive
git --no-pager diff          # only spacing should change
git commit -am "style: terraform fmt"
```

---

## 4. `tflint` failed

Each line: `file:line:col: Severity - message (rule_name)`.

| Situation | Do |
|---|---|
| A real problem (unused variable, deprecated syntax) | Fix the code. Then `tflint` and a `plan` of that stack (should be `No changes` for clean-ups). |
| The rule doesn't fit this code, on purpose | Ignore **that line only**, with a reason, on the line above it: `# tflint-ignore: rule_name # reason` |
| The rule doesn't fit the whole repo | Switch it off in `.tflint.hcl`, with a comment saying why: `rule "rule_name" { enabled = false }` |

Never switch a rule off just to get a green pipeline. If you can't write the reason, fix the code.

Example (Task 22): `variable "lxc_password" is declared but not used (terraform_unused_declarations)` in the three VM stacks: a copy-paste leftover. Fixed by deleting the block. `TF_VAR_lxc_password` in `.env`/CI is then simply ignored by Terraform.

---

## 5. `gitleaks` found something

**Rule zero: the job log must never show a secret.** Every `gitleaks` command uses `--redact`. Never run it without `--redact` when anyone else will see the output.

### 5.1 See the finding (redacted)

```powershell
gitleaks git . --redact --no-banner --verbose
```

Each finding shows `RuleID`, `File`, `Line`, `Commit`, `Date` and a `Fingerprint`. The secret shows as `REDACTED`.

### 5.2 Decide: real or not?

Check **without printing** the value, e.g. compare it with a current one:

```powershell
.\load-env.ps1
$old = ((git show <commit>:<file> | Select-String '<key>') -split '"')[1]
"length: " + $old.Length
"same as current: " + ($old -eq $env:<VARIABLE>)
Remove-Variable old
```

Then ask yourself: is it (or was it ever) used **anywhere**: this lab, other machines, accounts?

### 5.3 Act

| Finding is... | Do, in this order |
|---|---|
| **Real** (in use anywhere, or you're not sure) | 1. **Rotate it now**. 2. Remove it from the current code (use a variable / CI variable). 3. Then decide about the history (below). 4. Record the fingerprint in `.gitleaksignore` with "rotated on <date>". |
| **Dead** (placeholder, long rotated, never used) | Record the fingerprint in `.gitleaksignore`, with a comment saying why it's harmless |
| **False alarm** (looks like a secret, isn't) | Same: fingerprint + reason in `.gitleaksignore` |

**Ignoring or erasing a real secret doesn't make it safe. Rotating does.**

**Rewriting Git history** (`git filter-repo`) to erase a secret: only for a real secret in a **public** repo, or one that can't be rotated. It needs a force-push of every branch, changes every commit ID after it, and breaks links in docs and pipelines. In a private repo, after rotating, it isn't worth it.

### 5.4 `.gitleaksignore`

At the repo root (not included in this showcase copy). One fingerprint per line, `#` for comments:

```
# Reviewed <date>: <what it is, why it's harmless or what was rotated>
<commit>:<file>:<rule>:<line>
```

The fingerprint is printed by `--verbose`. It skips **exactly that finding** (that commit, file, rule and line): the same secret in a new commit is still caught.

### 5.5 Full history in CI

The jobs use `GIT_STRATEGY: clone` + `GIT_DEPTH: "0"`: a fresh, complete clone. GitLab's default is only the last 20 commits, which would miss older secrets.

`commits scanned` is lower than `git rev-list --count`: gitleaks scans **added lines**, so merges and deletion-only commits have nothing to scan. Every commit that adds text is scanned (proven by the drill: 164 → 165 with the fake token).

On a branch, CI scans that branch's history. `staging` and `prod` get scanned on their own pushes (the job has no `only:`).

---

## 6. Trivy (manual only)

Trivy and Checkov have hundreds of rules for AWS, Azure, Google Cloud and Kubernetes, and almost none for Proxmox. On all three repos: `0` findings everywhere (2026-12-07), while the code has real security-relevant settings it didn't notice (`insecure = true` in the providers, datacenter `policy_in = "ACCEPT"`).

**"0 misconfigurations" means no rule applied, not "secure".** Not in CI, to avoid a gate that always passes. Kept on the PC for manual checks, and worth adding if the lab ever deploys to a cloud or Kubernetes.

```powershell
trivy config --quiet C:\src\pve-01
```

---

## 7. Drill: prove a gate fails

After changing a gate, prove it on a throwaway branch (`pve-01`'s lint jobs run on every branch):

```powershell
git checkout -b test/<gate>-drill
# fmt:      Set-Content environments\dev\lxc\zz-test.tf "locals {`nx=1`n}"
# gitleaks: build the fake token at run time, so no file (this one included) ever contains it:
#   $fake = 'glpat' + '-' + (-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 20 | ForEach-Object { [char]$_ }))
#   Set-Content environments\dev\lxc\zz-test.txt "token = `"$fake`"   # FAKE drill" 
git add -A; git commit -m "test: <gate> drill (branch will be deleted)"
git push -u origin test/<gate>-drill
# check the job FAILS, then:
git checkout main
git branch -D test/<gate>-drill
git push origin --delete test/<gate>-drill
```

Create test files from PowerShell, not VS Code (a formatter could fix them on save and spoil the drill). Fake tokens only, never real ones, and **never write a token-shaped string into docs or scripts**: `gitleaks` can't tell fake from real, and would fail the branch the docs are committed to.

---

## 8. Install or upgrade a tool

All single binaries, verified by checksum, the same version on PC and runner (so local and CI agree).

| Tool | Release page | PC file | Runner file | Checksums |
|---|---|---|---|---|
| tflint | `github.com/terraform-linters/tflint` | `tflint_windows_amd64.zip` | `tflint_linux_amd64.zip` | `checksums.txt` |
| gitleaks | `github.com/gitleaks/gitleaks` | `gitleaks_<n>_windows_x64.zip` | `gitleaks_<n>_linux_x64.tar.gz` | `gitleaks_<n>_checksums.txt` |
| trivy (PC only) | `github.com/aquasecurity/trivy` | `trivy_<n>_windows-64bit.zip` | | `trivy_<n>_checksums.txt` |

Downloads: `https://github.com/<owner>/<repo>/releases/download/<tag>/<file>`. Latest tag: `(Invoke-RestMethod https://api.github.com/repos/<owner>/<repo>/releases/latest).tag_name`.

**PC** (into `C:\terraform\`, already on PATH):

```powershell
$mine     = (Get-FileHash "<zip>" -Algorithm SHA256).Hash.ToLower()
$expected = ((Select-String -Path "<checksums>" -Pattern "<platform file name>").Line -split '\s+')[0]
"match: " + ($mine -eq $expected)       # stop if False
Expand-Archive "<zip>" -DestinationPath "<dir>" -Force
Copy-Item "<dir>\<tool>.exe" C:\terraform\<tool>.exe -Force
```

**Runner** (CT 3000, root, into `/usr/local/bin`). First `pgrep -a '<tool>|terraform'`: no job running.

```bash
grep "<platform file name>" <checksums> | sha256sum -c -     # must say OK
# unzip -o <zip> <tool> -d /tmp/x     or     tar -xzf <tar.gz> -C /tmp/x <tool>
install -m 0755 /tmp/x/<tool> /usr/local/bin/<tool>
su -s /bin/sh gitlab-runner -c "<tool> --version"            # gitleaks: "gitleaks version"
```

After an upgrade: run the tool locally on all repos, then a pipeline in each. A new version can bring new rules: new findings are to-dos (section 4/5), not a reason to downgrade.

Update the versions in `runbook-version-management.md`, section 1.
