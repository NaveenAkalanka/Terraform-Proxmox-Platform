# Task 20: Module Versioning

**Status:** ✅ Done
**Scope:** two new repos (`terraform-proxmox-lxc`, `terraform-proxmox-vm`), the GitLab Terraform module registry, registry access for the PC and the pipeline, every LXC stack in `pve-01`, `pve-01`'s `.gitlab-ci.yml`, templates
**Goal:** Change modules without putting prod at risk: numbered releases, each environment pinned to a version, upgrades moved through the environments on purpose.

---

## Summary

| Part | Result |
|---|---|
| Layout | Both modules moved out of `pve-01` into their own repos, **with their Git history** (`git subtree split`): 11 commits for LXC, 12 for VM |
| Publishing | Own pipeline per module repo: `fmt` + `validate` on every push, `publish` to the **GitLab Terraform module registry** only on `vX.Y.Z` tags (job token, no stored secret) |
| Releases | `lxc/proxmox` **1.0.0**, **1.1.0** (new `environment` output); `vm/proxmox` **1.0.0** |
| Logins | PC: a read-only registry token in `.env` as `TF_TOKEN_gitlab_com`. Runner: `CI_JOB_TOKEN`, allowed by each module repo's job token settings |
| Stacks | All 5 LXC containers use the registry. **Every stack pins an exact version**: dev `1.1.0`; staging, mgmt, prod `1.0.0` |
| Proof | `1.1.0` released: dev took it, prod's plan stayed on `1.0.0`, `No changes` everywhere |
| Clean-up | `pve-01/modules/` removed on all three branches; templates point at the registry |
| Docs | `CHANGELOG.md` in each module repo; `runbook-module-release.md` |

**Done when:**
- [x] Prod uses a pinned module version (`lxc/proxmox` `1.0.0`; mgmt too)
- [x] A module change reaches dev without changing the prod plan (`1.1.0` in dev; prod plan still downloads `1.0.0`, `No changes`)
- [x] The CHANGELOG records what changed per version

---

## Important Concepts

### Why version modules at all

Before: every stack read the module straight from `../../../modules/lxc`. Any edit reached every environment's next plan (once promoted, in the case of staging and prod).

Analogy: every office prints the company handbook from the **shared drive**. Edit the master copy, and the next print everywhere has the change, ready or not. Versioning means printing **numbered editions**, and each office says which edition it uses.

The `staging`/`prod` branches already gave some protection, but promotion moves **everything at once**: a container edit and a half-tested module change travel together. Pinning separates them.

### Three ways to publish, and what production does

| | Layout | Publishing | Version ranges |
|---|---|---|---|
| A | modules in the same repo | Git tags, `source = "git::...?ref=lxc-v1.0.0"` | no |
| B | same repo | private registry | yes |
| **C (chosen)** | **module in its own repo** | **private registry** (GitLab) | yes |

In production, modules usually live in **their own repos** with their own tests, CHANGELOG and releases. Publishing is either Git tags (common, simpler) or a private registry (more mature). C is the closest to that.

### Semantic versioning

`MAJOR.MINOR.PATCH`:
- **MAJOR** (2.0.0): breaks callers (renamed/removed input, or anything that replaces resources)
- **MINOR** (1.1.0): new optional feature, existing callers see no changes. `1.1.0` (a new output) is one.
- **PATCH** (1.0.1): fix, no new inputs

### A published version never changes

`v*` tags are **protected** (Maintainers only), and published registry versions are never deleted. Anyone asking for "1.0.0" must always get the same code. A bad release is fixed **forward** (1.0.1).

Analogy: once an edition is printed and in libraries, you don't swap pages in it.

### Provider range in the module, exact pin in the caller

The module's `versions.tf` says `version = ">= 0.115.0, < 1.0.0"`:
- **floor** = the oldest version it was tested with (`proxmox_pool_membership` and the firewall resources need it). The old `~> 0.106` promised compatibility with versions that lack those resources.
- **ceiling** = below 1.0, because in 0.x any minor release may break

The **caller** (`pve-01`) pins the exact provider in its lock file (`0.115.0`). So the module repo has **no** lock file (it's gitignored): its CI runs `init` without one and tests against the **newest** version in the range (it got `0.123.1`, with no deprecation warnings). Two jobs, two questions: "does the module still work with the latest provider?" and "does my infrastructure use the version I tested?"

### Floating versions vs exact pins

After `1.1.0` was released, dev (`~> 1.0`) moved to it **with no commit at all**.

| | |
|---|---|
| Good | Fixes arrive without busywork |
| Bad | Git no longer says which module version built what. The same `pve-01` commit planned with 1.0.0 one day and 1.1.0 the next. The **lock file records providers, not modules.** A bad 1.x release reaches every floating environment without anyone deciding it. |

Analogy: a recipe that says "whatever flour is on the shelf". The day the cake goes wrong, nobody can say which flour was used.

Production practice (and HashiCorp's guidance for root configurations): **exact versions** in deploying stacks, ranges only inside reusable modules. Upgrades travel as one-line commits, environment by environment, usually opened by a bot (Renovate). **Decision: option C, exact pins everywhere.**

### Module source vs resource address

Switching `source` from a folder to the registry gave `No changes` in every stack, with no `moved` blocks. Terraform's addresses (`module.dev-app-01.proxmox_...`) come from the **module block name**, not from where the code is downloaded.

### Who can download a private module

| Who | How | Stored |
|---|---|---|
| PC | a read-only registry token | `.env` as `TF_TOKEN_gitlab_com` |
| Runner (`pve-01` jobs) | `CI_JOB_TOKEN` exported as `TF_TOKEN_gitlab_com` | nowhere: created per job |

Terraform reads registry credentials from `TF_TOKEN_<host>` (dots become underscores).

A job token from `pve-01` reaching **another** project is blocked unless that project lists `pve-01` in its **job token allowlist**. Analogy: your staff badge opens your own office. To enter the publisher's building, the publisher has to put your office on their visitor list. Each module repo's **Authentication log** shows every such visit.

### Local module cache

`.terraform/modules` keeps downloaded modules. A plain `terraform init` reuses them, so a newer version isn't fetched. `terraform get -update` re-checks **modules only**. `terraform init -upgrade` also does it, but it **also** moves providers past the lock file.

### Reuse beyond `pve-01`

Because the modules hold no Proxmox address or credentials (those are in each caller's `_provider.tf`), a second Proxmox, standalone (new repo) or a cluster node (`node_name`), uses the same module repos. Each caller pins its own version, so two labs can run different editions. Details: `runbook-module-release.md`, section E.

### Green is not "no changes"

When `pve-01/modules/lxc` was removed, all 15 jobs passed. That proved nothing depended on the folder (a stack that did would fail at `init`). But a plan with changes is green too. Telling them apart in the pipeline is Task 24.

---

## Scenario Reference

| Situation | What happens |
|---|---|
| New module version released | Nothing changes anywhere until a stack's `version` line is changed |
| `version = "1.1.0"` in dev, `"1.0.0"` in prod | Each pipeline downloads its own version; the `Downloading ...` line shows which |
| Stack switched from folder to registry | `No changes` (same code, same block name) |
| PC without `TF_TOKEN_gitlab_com` | `init`: `error looking up module versions: 401 Unauthorized` |
| Token **username** pasted instead of the token | Same `401` |
| `pve-01` not on a module repo's allowlist | `pve-01` jobs fail at `init` |
| Tag `v1.2` or `1.2.0` | No `publish` job (rule needs `vX.Y.Z`) |
| Tag a version that already exists | `publish` fails: bump instead |
| Need to undo a bad release | Release a fix (`x.y.z+1`); never delete or move a tag |
| Module edit, local plan still old | Cached module: `terraform get -update` |

---

## Implementation

### 1. Module repo: `terraform-proxmox-lxc` (project 40518391)

**History split** (in `pve-01`):

```powershell
git subtree split --prefix=modules/lxc -b lxc-module-export
cd C:\src
git init -b main terraform-proxmox-lxc
cd terraform-proxmox-lxc
git pull ..\pve-01 lxc-module-export
```

11 commits, files at the top of the repo, from `chore: initialize repository structure` to the Task 19 firewall commits. Old messages mention `pve-01` things: history is kept as it is.

**Repo files:** `.gitignore` (incl. `.terraform.lock.hcl`), `.gitattributes` (LF), `README.md` (usage with `source`/`version`), `CHANGELOG.md` (Keep a Changelog, SemVer), `.gitkeep` removed, and `versions.tf`:

```hcl
terraform {
  # precondition blocks need Terraform 1.2+
  required_version = ">= 1.2.0"

  required_providers {
    proxmox = {
      source = "bpg/proxmox"
      # Floor: the oldest version this module was tested with
      # (proxmox_pool_membership, guest firewall resources).
      # Ceiling: 0.x minor bumps may break, so stay below 1.0.
      # The CALLER pins the exact version in its lock file.
      version = ">= 0.115.0, < 1.0.0"
    }
  }
}
```

**First push:** rejected (`fetch first`). GitLab had created two commits at project creation ("Configure Secret Detection" and its deletion: net empty). Overwritten once with `git push --force-with-lease=main:0473d6e -u origin main`, with "Allowed to force push" switched on for that push only (the first attempt was refused because the toggle wasn't on yet).

**GitLab settings:**
- runner `gitlab-runner-01` (shell, tag `example-runner`) enabled for the project; instance runners off
- protected tags `v*`, Maintainers
- job token access for `example-org/pve-01`

**`.gitlab-ci.yml`:**

```yaml
default:
  tags:
    - example-runner

stages:
  - check
  - publish

fmt:
  stage: check
  script:
    - terraform version
    - terraform fmt -check -recursive -diff

validate:
  stage: check
  script:
    - terraform init -backend=false -input=false
    - terraform validate

publish:
  stage: publish
  rules:
    - if: '$CI_COMMIT_TAG =~ /^v\d+\.\d+\.\d+$/'
  variables:
    MODULE_NAME: lxc # registry address: gitlab.com/example-org/lxc/proxmox
    MODULE_SYSTEM: proxmox
  script:
    - VERSION="${CI_COMMIT_TAG#v}"
    - echo "Publishing ${MODULE_NAME}/${MODULE_SYSTEM} ${VERSION}"
    - tar -czf module.tgz *.tf README.md CHANGELOG.md
    - tar -tzf module.tgz
    - >
      curl --fail-with-body --silent --show-error
      --header "JOB-TOKEN: ${CI_JOB_TOKEN}"
      --upload-file module.tgz
      "${CI_API_V4_URL}/projects/${CI_PROJECT_ID}/packages/terraform/modules/${MODULE_NAME}/${MODULE_SYSTEM}/${VERSION}/file"
```

A normal push showed only `fmt` and `validate` (proof the rule works before relying on it). Runner Terraform: `v1.15.3`.

**Releases:**

| Tag | Commit | Content |
|---|---|---|
| `v1.0.0` | `dfba058b` | first standalone release |
| `v1.1.0` | `3f0dd0d` | output `environment` (the env tag, also the pool name) |

```hcl
output "environment" {
  description = "Environment tag of the container (dev, mgmt, prod, stage). It also names the pool the container is in."
  value       = local.env_pool
}
```

Both `publish` jobs: six files packaged, `{"message":"201 Created"}`.

### 2. Logins

**PC:** a group-level read-only registry token, stored in `.env` as `TF_TOKEN_gitlab_com`.

The first attempt put the token's **username** in `.env` instead of the token: `401`. Diagnosed without printing the value (prefix, length, quote/space checks), then the token was revoked and recreated.

PC test in a throwaway folder: `Downloading gitlab.com/example-org/lxc/proxmox 1.0.0 for sample...`. (`init` **does** then report missing required inputs: the download had already succeeded.)

**Runner:** `pve-01` `.gitlab-ci.yml`, `.terraform-base` > `before_script`:

```yaml
    - export TF_TOKEN_gitlab_com="${CI_JOB_TOKEN}"   # read private modules from the GitLab registry
```

A YAML formatter reformatted the rest of the file on save (indentation of the `-backend-config` continuation lines, blank lines, final newline): no effect on the pipeline, committed together and noted in the message.

### 3. Switching the stacks

```hcl
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.1.0"
```

| Stack | Container(s) | First | Now |
|---|---|---|---|
| dev/lxc | Dev-App-01 | `~> 1.0` | **`1.1.0`** |
| mgmt/lxc | Mgmt-Ansible-01, Mgmt-Jump-01 | `1.0.0` | `1.0.0` |
| staging/lxc | staging-web-01 | `~> 1.0` | **`1.0.0`** |
| prod/lxc | Prod-App-01 | `1.0.0` | `1.0.0` |

Every switch: local `terraform init` (provider stayed at the lock file's `0.115.0`) → `No changes` → commit → CI plan `No changes` with the `Downloading ...` line. The module repo's Authentication log showed `example-org/pve-01` from the first CI download.

Then `modules/lxc` removed from `pve-01` (no stack used it), templates updated, promoted to staging and prod.

### 4. The proof

After `v1.1.0`:

```
dev   (~> 1.0):  terraform get -update  ->  Downloading ... 1.1.0  ->  No changes
prod  (1.0.0):   terraform get -update  ->  Downloading ... 1.0.0  ->  No changes
git status: empty
```

Then the pinning decision (exact versions everywhere), committed and promoted. CI confirmed: `plan-dev-lxc` 1.1.0, `plan-staging-lxc` 1.0.0, `plan-prod-lxc` 1.0.0, all `No changes`.

### 5. Module repo: `terraform-proxmox-vm` (project 40518462)

Same route, applying the lessons:
- project created with README **and** Secret Detection unticked: first push went straight in
- 12 commits split from `modules/vm` (Task 04 to Task 19)
- `.gitattributes` with `.git* text eol=lf`: no CRLF leftovers
- same pipeline, `MODULE_NAME: vm`
- `v1.0.0` on `59fc5eb` (`ls-remote`: `refs/tags/v1.0.0^{}` = `815156fa...`), published, downloaded on the PC with the registry token

No stack used the VM module, so only the 7 VM templates changed, and `modules/vm` was removed. `pve-01` has no `modules/` folder on any branch.

### Commits on `pve-01` main

| Commit | Change |
|---|---|
| `f0cfca8` | docs: Task 19 docs and templates (were staged, uncommitted) |
| `cb6686e` | Dev-App-01 from the registry; CI exports `TF_TOKEN_gitlab_com` (+ YAML formatter whitespace) |
| `abb777e` | Mgmt-Ansible-01 and Mgmt-Jump-01 from the registry, pinned `1.0.0` |
| `055383a` | staging-web-01 (`~> 1.0`) and Prod-App-01 (`1.0.0`) from the registry |
| `dad41b3` | `modules/lxc` removed; LXC templates point at the registry |
| `db555f7` | exact pins everywhere (dev `1.1.0`, staging `1.0.0`); templates pin exactly |
| `c195efb` | `modules/vm` removed; VM templates point at the registry |

---

## Mistakes and Lessons

| What happened | Lesson |
|---|---|
| `.gitkeep` survived the first module commit | It wasn't deleted before `git add -A`. Check `git status` matches the plan before committing. |
| New repo had no `.gitattributes` | Every repo edited from Windows needs one **from the first commit** (CRLF lesson from Task 19). `.git*` files need their own line. |
| First push rejected: GitLab-created commits | Untick README **and** Secret Detection when creating a repo you'll push history into. `--force-with-lease=<branch>:<expected>` overwrites only what you inspected. |
| Instance runners were on | Turn them off for repos that should only run on your runner. |
| Module didn't show in "Package registry" | Terraform modules have their own page: **Deploy > Terraform module registry**. |
| Deploy token username used as the token | The token box shows **two** fields. Check a secret's shape (prefix, length) without printing it. |
| I said `init` doesn't check required inputs | It does, after downloading. The download line is what proves access. |
| `Select-String -Recurse` | Not a parameter: use `Get-ChildItem -Recurse -File \| Select-String`. |
| A YAML formatter rewrote `.gitlab-ci.yml` | Review `git diff` of CI files. Formatting-only changes ideally get their own commit. |
| "Float in dev/staging" first | Floating versions hide what ran. Exact pins everywhere; bumps are commits. |
| `git pull`: `Cannot fast-forward to multiple branches` (again) | `FETCH_HEAD` race with VS Code auto-fetch during a login prompt. `git.autofetch` off for the repo. |
| Search-and-replace also changed history docs and a runbook of past tests | Set "files to include" before Replace All. Old task docs and records of past tests stay as they were. |
| An empty `modules` folder stayed on disk | Git doesn't track empty folders. `Remove-Item` without `-Recurse` deletes only empty folders: a safe check. |

---

## Not done in this task (Parking Lot)

- Renovate (bot that opens version-bump merge requests): fits Task 23
- Runner Terraform `1.15.3` is behind (latest `1.17.2` when checked)
- The environment list (`dev`, `mgmt`, `prod`, `stage`) is still repeated in both modules, `import-vm.tf` and `_pools.tf`
- Module tests (`terraform test`) in the module repos: Task 21
- `terraform-docs` to generate the inputs/outputs table in the READMEs
- First CI download of `vm/proxmox`: the PC download is proven, a `pve-01` pipeline download isn't (no VM stack uses the module yet). Check the `init` log of the first VM built from it.
