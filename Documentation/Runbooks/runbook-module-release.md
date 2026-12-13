# Runbook: Releasing and Upgrading Terraform Modules

How to change a module, test it, release a new version, move each environment to it, and add a new module repo.

**Background:** `task-20-module-versioning.md`, `task-21-module-testing.md`, `task-22-ci-quality-gates.md`
**When a check fails** (fmt, tflint, gitleaks): `runbook-ci-quality-gates.md`
**Rules, inventory and routine maintenance:** `runbook-version-management.md`

---

## Where things are

| Module | Repo | Registry address | Local clone | Tests |
|---|---|---|---|---|
| LXC | `gitlab.com/example-org/terraform-proxmox-lxc` | `gitlab.com/example-org/lxc/proxmox` | `C:\src\terraform-proxmox-lxc` | `tests/validation.tftest.hcl`, `tests/behaviour.tftest.hcl` (25 runs) |
| VM | `gitlab.com/example-org/terraform-proxmox-vm` | `gitlab.com/example-org/vm/proxmox` | `C:\src\terraform-proxmox-vm` | `tests/modes.tftest.hcl` (12 runs) |

Registry page: module repo > **Deploy > Terraform module registry** (not "Package registry": that list doesn't show Terraform modules).

`pve-01` has **no** `modules/` folder any more. Every stack uses the registry, pinned exactly:

```hcl
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.1.1"
```

**Rule:** every stack pins an **exact** version. Each upgrade is a one-line commit, per environment, in this order: **dev → staging → mgmt/prod**.

---

## A. Pick the version number

| Change | Bump | Example |
|---|---|---|
| Breaks callers: renamed/removed input, a default that changes existing resources, anything that replaces containers/VMs | **MAJOR** | 1.4.2 → **2.0.0** |
| New optional feature or new rule, existing callers see `No changes`; raising the minimum Terraform or provider version | **MINOR** | 1.4.2 → **1.5.0** |
| Fix, no new inputs, no changes for callers who weren't affected | **PATCH** | 1.4.2 → **1.4.3** |

Not sure? Test with a caller (step B0). If any existing stack's plan shows changes, it's **not** a MINOR or PATCH for that caller: either make the change opt-in, or bump MAJOR.

---

## B. Change, test and release the module

Changes are made **in the module repo** (`terraform-proxmox-lxc` / `-vm`), never in `pve-01`: it has no `modules` folder.

### Do the tests need changing too?

The tests describe what the module **promises**. They change only when the promise changes.

| You changed... | Tests |
|---|---|
| **Added** an input, rule or output | **Add a test** in the same commit (e.g. a new rule: one run that a good value is accepted, one that a bad value is rejected) |
| **Fixed a bug** | **First** write a test that shows the bug (it fails), **then** fix it (it passes). The test stays, so the bug can't come back unnoticed. |
| **Tidied** the code, same behaviour | **Don't touch them.** They must still pass: that's the proof nothing changed. |
| **Changed behaviour on purpose** | An existing test fails. Update it **deliberately**, and the CHANGELOG says why (often MAJOR). |

**Warning sign:** a test fails and your first thought is "change the test so it passes". Ask first: did I **mean** to change this? If not, the test just caught a mistake: fix the code, not the test.

**0. Try it against a real stack (optional, plan only, never committed).** The tests use a fake Proxmox. To see what a change would do to a real container, point one dev stack at the folder on disk for a moment:

```hcl
  source  = "../../../../terraform-proxmox-lxc"   # TEMP: local test, never commit
  # version = "1.1.1"                             # a local folder can't have a version
```

```powershell
cd C:\src\pve-01\environments\dev\lxc
..\..\..\load-env.ps1
terraform init
terraform plan          # what the change would do to a real container
```

Then put the two lines back, run `terraform init` again (back to the registry), and check `git status` shows nothing for that file. **Plan only, never apply from a local source:** the pipeline would build from the registry version, not what you applied.

**1. Change** (in the module repo, VS Code):
- edit the `.tf` files
- add or adjust tests in `tests/` (table above)
- `CHANGELOG.md`: add a section under `## [Unreleased]`:

```markdown
## [1.2.0] - YYYY-MM-DD

### Added / Changed / Fixed
- what changed, from a caller's point of view
```

**2. Test, check and push:**

```powershell
cd C:\src\terraform-proxmox-lxc
git pull
terraform init               # first time, or after a provider range change
terraform fmt -recursive
terraform test               # all runs must pass
tflint --format compact      # no output = clean (uses the repo's .tflint.hcl, preset "all")
gitleaks git . --redact --no-banner --log-opts="-5"   # last commits: no leaks
git status --short
git add -A
git commit -m "feat: <what changed>"
git push
```

Always `fmt -recursive`: plain `terraform fmt` skips `tests/`, and the tag pipeline's `fmt` check doesn't (LXC `v1.2.0` was tagged and never published because of this; fixed forward as `1.2.1`).

No `load-env.ps1` needed: the tests never contact Proxmox or GitLab. `init` creates a `.terraform.lock.hcl`: it's gitignored on purpose (module repos test the newest provider in their range).

Wait for the pipeline: `fmt`, `validate`, **`test`**, `tflint` and `gitleaks` green. **Never tag a commit whose checks haven't passed.**

**3. Release:**

```powershell
git status --short                       # must be empty
git tag -a v1.2.0 -m "v1.2.0: <summary> (see CHANGELOG.md)"
git push origin v1.2.0
```

| Command | What it does |
|---|---|
| `git tag -a v1.2.0 -m ...` | Labels the commit **on the PC only**. Nothing is published. |
| `git push origin v1.2.0` | Sends the tag to GitLab: **this is the trigger** |
| (automatic) | Tag pipeline: stage `check` (`fmt`, `validate`, `test`, `tflint`, `gitleaks`), then **`publish`** uploads to the registry. GitLab starts `publish` only if **every** `check` job passed: a failing test = nothing published. |

`git push` alone never pushes tags: tag without pushing it = nothing published.

**4. Verify:**
- tag pipeline: all `check` jobs and **`publish`** green; `publish` log ends with `{"message":"201 Created"}` and lists the six packaged files (the `tests/` folder is **not** packaged: callers don't download it)
- registry: the new version listed, older versions still there

**Never:** delete or move a published tag, or delete a version in the registry. A bad release is fixed **forward** (`1.2.1`). Protected tags (`v*`, Maintainers) enforce this for tags.

---

## C. Move the environments to the new version

**1. Dev first** (`pve-01`, VS Code): in each dev stack file using the module, change the `version` line to the new version.

**2. Local plan:**

```powershell
cd C:\src\pve-01\environments\dev\lxc
..\..\..\load-env.ps1
terraform get -update        # modules only; init -upgrade would ALSO move providers past the lock file
terraform plan
```

The `Downloading ... <version>` line shows which version was used. A MINOR/PATCH should give `No changes` (unless the release was meant to change something).

The PC plans with a read-only token (Task 27): LXC and firewall stacks plan from the PC; VM stacks are planned in CI only, so check the VM module's effect in the pipeline plan. Apply through the pipeline. `scripts/Check-Versions.ps1` shows afterwards which pins are still behind.

**Skipping versions** (e.g. mgmt `1.0.0` → `1.2.1`): read every CHANGELOG entry in between first and write down the expected plan, then compare.

**A release with a `removed` block** (e.g. LXC `1.2.x`, VM `1.2.0`: the old `proxmox_pool_membership`): every existing machine shows `... will no longer be managed by Terraform, but will not be destroyed` plus a warning, and `0 to add, 0 to change, 0 to destroy`. Check that **only** the expected resource is listed. It appears once per stack, on the apply that drops it from state. In MRs the Terraform report shows `0 / 0 / 0` for it: read the log.

**3. Commit, push, apply dev** through the pipeline if the plan has changes. Check the `plan-dev-lxc` log shows the new version.

**4. Staging:** same one-line change in `environments/staging/...` on `main`, then an MR `main → staging`: read the Terraform report, merge, apply (`runbook-promotion.md`, section C).

**5. mgmt and prod:** same one-line change, once staging has run the new version. mgmt: on `main`, applied from the `main` pipeline. prod: on `main`, then promoted with an MR `staging → prod` (`runbook-promotion.md`, section D), so prod gets exactly what staging tested. The staging and prod lines can go in the same commit: each only takes effect when promoted.

**6. Templates:** update the `version` line in `Documentation/Templates/...` to the newest version. In VS Code search-and-replace, set **files to include** to `Documentation/Templates` first, and include the line's comment in the search text so only template version lines match.

Check which version every stack uses:

```powershell
cd C:\src\pve-01
Get-ChildItem environments -Recurse -Filter *.tf | Select-String -Pattern 'example-org/(lxc|vm)/proxmox' -Context 0,1 | ForEach-Object { "$($_.Filename): $($_.Context.PostContext)" }
```

### If a release causes trouble

Never delete or move the tag, never delete the registry version. Two options:

| Option | How |
|---|---|
| **Roll back an environment** | Change its `version` line back to the previous number and apply. Old editions stay in the registry. |
| **Fix forward** | Write a test that shows the problem, fix the module, release a PATCH (`1.2.1`), roll that out from dev again |

Because environments upgrade one at a time, a bad release normally stops in dev.

---

## D. A new module repo (checklist)

From Task 20 (LXC, then VM) and Task 21 (tests). In order:

| # | Step | Detail |
|---|---|---|
| 1 | GitLab: new blank project in `example-org`, private | Name `terraform-proxmox-<name>`. **Untick** "Initialize with README" **and** "Enable Secret Detection" (both create commits that block the first push) |
| 2 | Split history from `pve-01` (if the code lived there) | `git subtree split --prefix=modules/<name> -b <name>-module-export`, then `git init -b main ..\terraform-proxmox-<name>` and `git pull ..\pve-01 <name>-module-export` |
| 3 | Repo files | `.gitignore` (incl. `.terraform.lock.hcl`), `.gitattributes` (LF, incl. `.git*`), `README.md`, `CHANGELOG.md`, `.tflint.hcl` (preset `all`), `.gitlab-ci.yml` (copy `Documentation/Templates/module-repo.gitlab-ci.template`, set `MODULE_NAME`), delete `.gitkeep` |
| 4 | `versions.tf` | `required_version`: `">= 1.9.0"` if a validation rule refers to another variable (otherwise `">= 1.2.0"` is enough for preconditions); provider **range** `">= <oldest tested>, < 1.0.0"`. The caller's lock file pins the exact provider. |
| 5 | Tests | `tests/<topic>.tftest.hcl` with `mock_provider "proxmox" {}`: every input rule (accepted + rejected) and the module's choices. `terraform test` green locally. |
| 6 | Line endings | `git add --renormalize .`, commit, then `git rm --cached -r -q .` + `git reset --hard`; `git ls-files --eol \| Select-String 'w/crlf'` prints nothing |
| 7 | Push | `git remote add origin ...`, `git push -u origin main` |
| 8 | Runner | Settings > CI/CD > Runners: enable `gitlab-runner-01` (chain icon; **not** pause, **not** the bin). Instance runners **off**. |
| 9 | Protected tags | `v*`, Maintainers |
| 10 | Job token access | allow `example-org/pve-01` to download the module |
| 11 | Pipeline | `fmt`, `validate`, `test`, `tflint`, `gitleaks` green (a pipeline queued before step 8 may sit pending for a moment, then runs by itself) |
| 12 | Release `v1.0.0` | Section B, steps 3-4 |
| 13 | PC download test | throwaway folder, `module "sample" { source = ..., version = "1.0.0" }`, `terraform init` → `Downloading ...`; "Missing required argument" errors **after** it are fine. Delete the folder. |
| 14 | Switch stacks | Section C. Plans must be `No changes`: the resource addresses come from the module **block name**, not the source. |
| 15 | Remove the old folder from `pve-01` | prove no users (`Select-String ... 'modules/<name>'`), delete, fix templates (not old task docs or records of past tests), commit, promote |

---

## E. Using the modules from another Proxmox or another repo

The modules contain no Proxmox address or credentials: those are in each caller's `_provider.tf`. Any repo can use them.

| Case | Code | Module repos |
|---|---|---|
| Second **standalone** Proxmox | new repo (e.g. `pve-02`) with its own stacks, state, `_provider.tf` | same modules; each repo pins its own versions |
| Second node **in the same cluster** | existing `pve-01` stacks, `node_name = "pve-node-02"` per instance | same modules |

**What the modules expect on the target Proxmox:**

| Expectation | On a new standalone PVE |
|---|---|
| Pools `dev`, `mgmt`, `prod`, `stage` | create them (like `mgmt/vms/_pools.tf`) |
| LXC template (default `local:vztmpl/ubuntu-24.04-...`) | download it, or pass `template_file_id` |
| Security groups in `security_groups` | create them (own firewall stack) |
| `node_name` | set it: the module default is `pve-node-01` |
| VM images and snippets | per host: that PVE needs its own |
| Unique VMIDs | across all nodes of a cluster |
| Terraform version | VM module needs **1.9+** |

**Access for a new repo:** the pipeline needs read access to the module repos (GitLab job token access), `TF_TOKEN_gitlab_com="${CI_JOB_TOKEN}"` exported in its CI, and a runner that can reach that Proxmox.

---

## F. Troubleshooting

### Releases and access

| Symptom | Cause | Fix |
|---|---|---|
| `git push` to a new repo: `rejected (fetch first)` | GitLab created commits at project creation (README / Secret Detection) | Inspect (`git log origin/main`, `git show --stat`). If nothing worth keeping: allow force push on `main` for one push, `git push --force-with-lease=main:<their-commit> -u origin main`, turn it back off |
| `You are not allowed to force push code to a protected branch` | The "Allowed to force push" toggle isn't on (or not saved) | Settings > Repository > Protected branches |
| Jobs **pending** in a module repo | No runner with tag `example-runner` assigned | Section D step 8 |
| `publish` didn't run on a tag pipeline | A `check` job (often `test`) failed, or the tag doesn't match `vX.Y.Z` | Fix and release the **next** version number; use `vMAJOR.MINOR.PATCH` |
| `publish` job fails with an error saying the package/version already exists | That version is already published | Bump the version. Never delete the old one. |
| PC `init`: `401 Unauthorized` | Registry token missing or wrong | Check `TF_TOKEN_gitlab_com` in `.env` |
| CI `init`: module download fails | `pve-01` has no job token access to the module repo | Module repo: Settings > CI/CD > Job token permissions |
| Local plan uses an older version than expected | `.terraform/modules` cache: plain `init` reuses what's downloaded | `terraform get -update` |
| `git pull`: `Cannot fast-forward to multiple branches` | Another process wrote `FETCH_HEAD` (VS Code auto-fetch, often during a login prompt) | `git.autofetch` = false for the repo; `git fetch origin` then retry. Nothing is damaged. |
| VS Code: "Unable to load schema ... ci.json: ECONNRESET" on `.gitlab-ci.yml` | The YAML extension couldn't download GitLab's schema | Reload Window. Editor only, the file is fine. Don't use "Fix". |

### Tests

| Symptom | Cause | Fix |
|---|---|---|
| Runs after a failed run show `skip` | A failure skips the rest **of that file** | Fix the first failure, run again. Keep tests in a few files by topic so one area can't hide another. |
| `Missing expected failure ... var.X was expected to report an error but did not` | The rule doesn't fire: it's missing or was loosened, **or** something else stopped the plan first | Read the errors above it: if another rule or the provider stopped it, point `expect_failures` at the right thing |
| `expect_failures` for a rule on another variable | Variable rules: `[var.name]`. Preconditions on a resource: `[resource_type.name]` (no `[0]`) | Point at what's meant to fail |
| A test fails with an error from the **provider** (e.g. `must be a valid DNS name`, `clone.0.vm_id is required`) | The mock still runs the real provider's own checks | Often fine (a second safety net), but the module should have its own rule with a clear message, so callers see **its** inputs' names |
| `Invalid template interpolation value ... is null` in a rule | An `error_message` puts a possibly-null variable into text | Use `${coalesce(var.x, "null")}` |
| `Unsupported argument` / unknown attribute in an `assert` | Wrong path into a nested block | Blocks are lists: `resource.this.block[0].attribute`. A `count` resource needs `[0]` first. |
