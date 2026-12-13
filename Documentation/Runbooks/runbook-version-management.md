# Runbook: Managing and Maintaining Versions

How to keep track of every version in the lab, the rules for changing them, and the routine that stops them drifting out of date.

**Mechanics** (how to release a module, how to bump a stack): `runbook-module-release.md`
**Background:** `task-20-module-versioning.md`, `task-12-lifecycle-rules.md` (lock files), `task-17-terraform-managed-cloud-images.md` (pinned images)

---

## 1. What has a version

| Thing | Set where | Who decides | Current (2026-12-10) |
|---|---|---|---|
| **LXC module** | `version = "..."` in each container file in `pve-01` | each stack | dev, staging, prod `1.1.1`; mgmt `1.0.0`. Latest: `1.1.1` |
| **VM module** | `version = "..."` in VM stack files and templates | each stack | no users yet (templates `1.1.0`). Latest: `1.1.0` |
| **Provider `bpg/proxmox`**, allowed range | `versions.tf` in each **module repo** | the module | `>= 0.115.0, < 1.0.0` |
| **Provider**, exact version used | `.terraform.lock.hcl` in each **`pve-01` stack** | each stack | `0.115.0` everywhere |
| **Terraform CLI**, minimum | `required_version` in each module's `versions.tf` | the module | LXC `>= 1.2.0`; VM `>= 1.9.0` (rules that refer to other variables) |
| **Terraform CLI**, installed | PC and runner (CT 3000) | you | **`1.17.3`** on both (upgraded 2026-12-06) |
| **tflint** | PC `C:\terraform\tflint.exe`, runner `/usr/local/bin/tflint` | you | `0.66.0` on both (bundled `ruleset.terraform` 0.17.0) |
| **gitleaks** | PC `C:\terraform\gitleaks.exe`, runner `/usr/local/bin/gitleaks` | you | `8.30.1` on both |
| **Runner** CT 3000 | Proxmox UI (size), `/etc/gitlab-runner/config.toml` (`concurrent`) | you | 2 CPU, 3 GiB, `concurrent = 5` (2026-12-10; measured peak ≤ 680 MiB) |
| **jq** (MR plan report) | runner only, Ubuntu package (`apt install jq`) | you | `1.7` (2026-12-08). Updated with the runner's normal `apt upgrade`. |
| **Trivy** (manual only, not in CI) | PC `C:\terraform\trivy.exe` | you | latest at install (2026-12-07) |
| **Cloud images** | pinned URLs in `mgmt/vms/_images.tf` | `mgmt/vms` | see its `images` output |

Two layers to keep apart:
- **Modules** say what they **can** work with (a range)
- **`pve-01` stacks** say exactly what they **do** use (exact module version, lock file for the provider)

Analogy: a recipe says "any oven from 2020 or newer". Each kitchen writes down which exact oven it has.

---

## 2. The rules

| # | Rule | Why |
|---|---|---|
| 1 | **Exact versions in every stack.** No `~>` in `pve-01`. | Git must always say what built what. A floating version changes with no commit. |
| 2 | **Upgrade order: dev → staging → mgmt → prod.** Never skip. | A problem stops in the first environment that meets it. |
| 3 | **Prod and mgmt run only what staging has run.** | Staging is the dress rehearsal for prod. |
| 4 | **One kind of change per commit.** A module bump, a provider upgrade and a config change go in separate commits. | When a plan shows changes, you know which cause to blame. |
| 5 | **A published version never changes.** No deleting, no moving tags, no deleting registry versions. | Anyone asking for `1.0.0` must always get the same code. |
| 6 | **Every release has a CHANGELOG entry.** MAJOR releases also have **upgrade notes**. | The reader of a bump needs to know what to expect in the plan. |
| 7 | **Release only from a green commit.** | A tag is a promise that the code passed its checks. |
| 8 | **Never apply from a local module folder.** Plan only. | The pipeline builds from the registry version, not from your disk. |
| 9 | **The lock file is committed and reviewed.** A changed `.terraform.lock.hcl` is a provider upgrade, even if nobody meant it. | It's the only record of the provider version. |

---

## 3. See what's in use (inventory)

Run from `C:\src\pve-01`.

**Module version per stack:**

```powershell
Get-ChildItem environments -Recurse -Filter *.tf |
  Select-String -Pattern 'example-org/(lxc|vm)/proxmox' -Context 0,1 |
  ForEach-Object { "{0,-28} {1}" -f $_.Filename, ($_.Context.PostContext -join ' ').Trim() }
```

This shows the `main` branch. Staging and prod run what's on **their** branches:

```powershell
git fetch origin
git --no-pager grep -n -A1 'example-org/lxc/proxmox' origin/staging -- environments/staging
git --no-pager grep -n -A1 'example-org/lxc/proxmox' origin/prod -- environments/prod
```

**Provider version per stack:**

```powershell
Get-ChildItem environments -Recurse -Filter .terraform.lock.hcl -Force |
  Select-String -Pattern '^\s+version\s+=' |
  ForEach-Object { "{0,-45} {1}" -f ($_.Path -replace '.*environments\\',''), $_.Line.Trim() }
```

Every line should show the same version, unless an upgrade is moving through the environments.

**Latest published module versions** (uses the deploy token, read only):

```powershell
.\load-env.ps1
foreach ($m in 'lxc','vm') {
  $r = Invoke-RestMethod "https://gitlab.com/api/v4/packages/terraform/modules/v1/example-org/$m/proxmox/versions" `
       -Headers @{ Authorization = "Bearer $env:TF_TOKEN_gitlab_com" }
  "$m : " + (($r.modules.versions.version | Sort-Object { [version]$_ }) -join ', ')
}
```

**Terraform CLI:**
- PC: `terraform version`
- runner: the first line of any module repo `fmt` job log (`terraform version` is printed there)

**What CI actually used:** every `plan` log has a `Downloading gitlab.com/example-org/... <version>` line per module and an `Installing bpg/proxmox vX` line.

---

## 4. Module versions

### How far behind is OK

| Gap between an environment and the latest release | Action |
|---|---|
| PATCH behind (`1.1.0` vs `1.1.1`) | Move it up at the next maintenance round. Fixes are why patches exist. |
| MINOR behind (`1.0.0` vs `1.1.0`) | Fine for a while. Move up when staging has run it. |
| Two or more MINOR behind | Plan the upgrade now: the bigger the jump, the harder it is to see which change caused a plan diff. |
| MAJOR behind | Allowed, but read the upgrade notes and do it on purpose, one environment at a time. |

### Moving an environment up

Mechanics: `runbook-module-release.md`, section C. In short: change the one `version` line, `terraform get -update`, plan, commit, apply, next environment.

Before moving prod, compare its plan with what dev showed for the same version. They should match.

### Old versions

- They stay in the registry for good (rule 5). Anyone pinned to them keeps working.
- Fixes go into the **newest** MINOR only. If an environment on an old version needs a fix, it moves up; old versions don't get patched.
- To retire a version, write it in the CHANGELOG ("1.0.x: no longer used by any stack, no further fixes"). Don't delete it.

### MAJOR releases

A MAJOR (`2.0.0`) means existing callers may see changes or replacements. Before releasing:

1. Test with a local source (`runbook-module-release.md`, B step 0) against **every** kind of caller (pet, cattle group, each environment's setup)
2. If a resource address changes inside the module, add a **`moved` block in the module** (Task 13) so callers get a move, not a destroy + create
3. Write **upgrade notes** in the CHANGELOG:

```markdown
## [2.0.0] - YYYY-MM-DD

### Upgrade notes
- Input `x` renamed to `y`: change it in every caller before bumping
- Expected plan on upgrade: `N to change`, no replacements

### Changed
- ...
```

4. Roll it out like any version, slower: one environment per day is reasonable for a MAJOR

---

## 5. Provider versions (`bpg/proxmox`)

The provider moves fast (several releases a month). Two places, two jobs:

| Place | Job |
|---|---|
| Module repo CI | runs `init` without a lock file, so it **always tests the newest** provider in the range. A green module pipeline = the module works with the latest provider. Watch its log for **deprecation warnings**. |
| `pve-01` lock files | decide what actually runs. They don't move until you upgrade them. |

### Upgrading the provider in `pve-01`

One stack at a time, dev first (rule 2), in its own commit (rule 4):

```powershell
cd C:\src\pve-01\environments\dev\lxc
..\..\..\load-env.ps1
terraform init -upgrade                     # moves the provider to the newest allowed version
terraform providers lock -platform=windows_amd64 -platform=linux_amd64   # checksums for PC and runner (Task 12)
terraform plan                              # look for changes AND deprecation warnings
git --no-pager diff .terraform.lock.hcl     # the version line changed, nothing else surprising
```

- Read the provider's release notes for every version you jump over
- `No changes` and no warnings: commit the lock file, then repeat for the next stack
- Changes or warnings: stop, understand them first. A provider upgrade that wants to change containers is the classic surprise.

`-upgrade` also re-checks **modules**, but with exact pins they can't move. That's another reason for rule 1.

### When a module needs a newer provider

If a module starts using something that only exists in a newer provider:
1. Upgrade the provider in **every** `pve-01` stack first (above)
2. Then raise the module's floor (`>= 0.120.0, < 1.0.0`) and release it as **at least a MINOR**, with a CHANGELOG line: "Requires bpg/proxmox >= 0.120.0"

The other way round, a stack still on the old provider fails at `init` with "no available releases match the given constraints".

### When the provider reaches 1.0

The modules' ceiling (`< 1.0.0`) stops it from being picked up automatically. Test it on purpose: raise the ceiling in a module branch, run its CI, plan with a local source, then release.

---

## 6. Terraform CLI versions

- The PC and the runner should run the **same** Terraform version, so a local plan and a CI plan behave the same
- Modules state a minimum (`required_version = ">= 1.2.0"`). Raise it only when a module uses a newer language feature, and treat that like raising the provider floor (stacks' Terraform first, then the module)
- Upgrade order: PC first (plan a few stacks, compare with CI), then the runner. Note the version in the inventory table (section 1).
- Until both are on the new version, run only **plans** on the PC (a plan writes no state)

### How (both are a single binary, not a package)

| | PC (Windows) | Runner (CT 3000, Ubuntu) |
|---|---|---|
| Binary | `C:\terraform\terraform.exe` | `/usr/bin/terraform` (`/bin` is the same folder). Not from apt, even though HashiCorp's apt repo is configured. |
| Download | `terraform_<v>_windows_amd64.zip` | `terraform_<v>_linux_amd64.zip` |
| Verify | `Get-FileHash` vs the line in `terraform_<v>_SHA256SUMS` | `grep linux_amd64.zip terraform_<v>_SHA256SUMS \| sha256sum -c -` → `OK` |
| Keep the old one | `C:\terraform\terraform-<old>.exe` | `/root/terraform-<old>` |
| Swap | `Copy-Item <unzipped>\terraform.exe C:\terraform\terraform.exe -Force` | first `pgrep -a terraform` (no job running), then `install -m 0755 <unzipped>/terraform /usr/bin/terraform` |
| Check | `terraform version`, then a plan: `No changes` | `terraform version` as root **and** `su -s /bin/sh gitlab-runner -c "terraform version"`, then run a pipeline |

Downloads: `https://releases.hashicorp.com/terraform/<v>/`. Never install a file whose checksum doesn't match. Going back = copy the kept old binary over the new one.

---

## 7. Maintenance routine

| When | What | Time |
|---|---|---|
| **After every module release** | Move dev up. Check its CI plan log shows the new version. | 10 min |
| **Before every promotion** | The MR's **Changes** tab: any version changes in it? Expected ones only. Then the Terraform report (`runbook-promotion.md`). | 2 min |
| **Monthly** | Run the inventory (section 3). Move lagging environments up (section 4). Glance at the module repos' latest `validate` logs for deprecation warnings. | 30 min |
| **Every 2-3 months** | Provider upgrade, dev → prod (section 5). Terraform CLI upgrade on PC and runner (section 6). tflint and gitleaks upgrades on PC and runner (`runbook-ci-quality-gates.md`). | 1-2 h |
| **Before every module release** | `terraform test` green locally and in CI (`runbook-module-release.md`, section B). | 1 min |
| **Yearly, with the token renewal (April)** | Update section 1's "Current" column. Retire unused old versions in the CHANGELOGs. | 15 min |

A calendar reminder for the monthly round keeps it from being forgotten.

---

## 8. Quick checks before you approve a plan

| You see in the plan or log | Means |
|---|---|
| `Downloading gitlab.com/example-org/lxc/proxmox X` | the module version this run used. Is it the one the file says? |
| `Installing bpg/proxmox vX` | the provider version from the lock file |
| `.terraform.lock.hcl` in a commit's diff | a provider upgrade: one stack, own commit, reviewed |
| `version` line changed in a promotion diff | an upgrade travelling to staging/prod: was it run in the environment before? |
| Deprecation warning | the code still works, but the next provider release may not. Fix it in the module, release a MINOR. |
| `~ update in-place` / `-/+` after a version-only change | the new version changes things. Expected (read the CHANGELOG) or stop. |
