# Task 22: CI Quality Gates

**Status:** ✅ Done
**Scope:** `pve-01`, `terraform-proxmox-lxc`, `terraform-proxmox-vm` (`.gitlab-ci.yml`, `.tflint.hcl`), the three VM stacks' `_provider.tf`, tools on the PC and the runner
**Goal:** Stop formatting mistakes, sloppy code and committed secrets in the pipeline, before any plan runs or any module is released.

---

## Summary

| Part | Result |
|---|---|
| Format | `fmt` gate in `pve-01` (new stage `lint`, first, every branch). Modules already had one. **Proven by drill.** |
| Lint | `tflint` 0.66.0 in all three repos: `pve-01` preset `recommended`, modules preset `all` (stricter, shared code) |
| Lint findings | 3 in `pve-01`: unused `lxc_password` variable in the dev/staging/prod VM stacks. **Fixed.** Modules: clean even under `all`. |
| Secrets | `gitleaks` 8.30.1 in all three repos, scanning the **full history** (`GIT_DEPTH: 0`). **Proven by drill.** |
| Secret findings | A few old findings, each reviewed and either fixed or suppressed with a written reason. |
| Security scan | Trivy tried on all three repos: **0 findings**, because it has almost no Proxmox rules. **Kept off CI**, on the PC for manual use. |

**Done when:**
- [x] A badly formatted file fails the pipeline (drill branch `test/fmt-gate`: `fmt` failed with the diff)
- [x] Scan findings are reviewed and either fixed or deliberately suppressed (tflint: fixed; gitleaks: reviewed, suppressed with the reason; Trivy: reviewed, not adopted)

---

## Important Concepts

### What quality gates add

`validate` and `plan` check whether the code **works**. Quality gates check **how it's written**, and catch what a plan can't see:

| Gate | Catches |
|---|---|
| `fmt` | messy formatting |
| `tflint` | code that works but is wrong or sloppy: unused declarations, deprecated syntax, missing types, descriptions or version pins |
| `gitleaks` | secrets in any commit |
| Trivy / Checkov | insecure settings in cloud and Kubernetes code |

Analogy: a building plan goes through a spelling check, a rules check and a safety inspection before anyone starts digging.

In `pve-01` they run in a new first stage, `lint`, on every branch: a failure stops the pipeline before any `validate` or `plan`. In the module repos they're in stage `check`, so a failure also blocks `publish`.

### Prove a gate fails

A gate that has never been seen closing is a gate you hope works. Each was proven on a throwaway branch:
- **fmt:** `locals { badly_formatted=1 }`, created from PowerShell (so no editor tidies it). The job failed and printed the fix: `-badly_formatted=1` / `+  badly_formatted = 1`.
- **gitleaks:** a **fake** GitLab token (`glpat-` followed by 20 made-up characters). The job failed with `RuleID: gitlab-pat`, value `REDACTED`.

The docs themselves must never contain a token-shaped string, fake or not: the first version of this doc did, and `gitleaks` failed `main` on it (see Mistakes and Lessons).

Both branches deleted afterwards (locally and on GitLab).

Analogy: a fire drill. You set off the alarm on purpose to check it rings, in a building where nobody's in danger.

### Unused declarations are small lies

`tflint` found `variable "lxc_password"` in the three VM stacks, which build no containers: a copy-paste leftover from Task 09. Nothing broke, but a reader assumes a stack that declares a container password uses one. Deleting it was safe: Terraform ignores a `TF_VAR_...` environment variable when no variable of that name is declared.

Analogy: a key on your ring for a door you don't have. Harmless, until someone wonders what it opens.

### Stricter rules for shared code

The module repos use `tflint`'s `all` preset (every variable and output has a type and a description, `snake_case` names, standard file layout). Shared code gets a stricter proofreader than one stack's files. Both modules passed it with no change: Tasks 14 and 21 had left them in good shape. To be sure a clean result wasn't a missing config, the `.tflint.hcl` files were checked.

### Secrets live in the history

A secret committed once and deleted in the next commit is **still in the history**, readable by anyone who can clone the repo. So `gitleaks git` scans every commit, and CI uses a full clone (`GIT_STRATEGY: clone`, `GIT_DEPTH: "0"`): by default GitLab fetches only the last 20 commits.

Analogy: checking not only what's on your desk today, but every page that ever went through the photocopier.

**`--redact` everywhere:** a scanner must never print what it finds. Job logs are readable by anyone with access to the project (the Task 18 lesson).

### Rotate first, then decide

| Finding | Order |
|---|---|
| Real (in use anywhere, or unsure) | rotate **first**; then remove from current code; then history; then record |
| Dead or false alarm | record the fingerprint in `.gitleaksignore`, with the reason |

Ignoring or erasing a real secret doesn't make it safe. Only rotating does. Rewriting Git history is for real secrets in **public** repos or secrets that can't be rotated; in a private repo, after rotation, it costs more than it gains (force-push every branch, every later commit ID changes).

### Checking a secret without seeing it

Old findings were checked without printing the value: `git show <commit>:<file>` into a variable, then only its **length** and a comparison against the current value were printed, then the variable cleared. On a container, `chage -l root` shows when root's password last changed (a date, never the password).

### Measure what you scan (and don't over-trust your own explanation)

CI scanned 164 commits, the PC 184, `main` has 177 (175 without merges), all branches 214. Two guesses at the reason (branches, then merges) didn't fully explain it. The likely cause, unconfirmed: gitleaks only scans **added lines**, so deletion-only commits and merges have nothing to scan. Instead of guessing further, the drill proved what matters: a new commit with a secret is scanned and fails the job (164 → 165).

### "0 findings" is not "secure"

Trivy reported `0` misconfigurations for every stack and both modules, while the code has Proxmox-specific security settings it can't evaluate at all. Its rules cover AWS, Azure, Google Cloud and Kubernetes, not Proxmox. A gate that always passes gives false comfort: **not adopted in CI**, kept on the PC.

Analogy: an inspector trained only on lorries checks your motorbike, finds no problem with the trailer hitch, and passes it.

---

## Scenario Reference

| Situation | Result |
|---|---|
| Badly formatted file pushed to any branch | `pve-01` `fmt` fails, nothing else runs |
| Unused variable | `tflint` warning → job fails (`--minimum-failure-severity=warning`) |
| Secret in a new commit | `gitleaks` fails, value `REDACTED` in the log |
| Same secret already listed in `.gitleaksignore`, but in a **new** commit | caught (fingerprints are per commit, file, rule and line) |
| Lint or secret failure on a module tag pipeline | `publish` doesn't run, nothing released |
| `.tflint.hcl` missing | `tflint` runs with defaults: a clean result can be misleading |
| `tflint --recursive` with a relative `--config` | looked up again in each folder: use a full path (`$PWD\...`, `${CI_PROJECT_DIR}/...`) |
| Trivy on Proxmox code | `0` (no rules apply) |

---

## Implementation

### `pve-01` `.gitlab-ci.yml`

```yaml
stages:
  - lint
  - validate
  - plan
  - apply

# ---- quality gates (whole repo, every branch) ----
fmt:
  stage: lint
  script:
    - terraform fmt -check -recursive -diff

tflint:
  stage: lint
  script:
    - tflint --version
    - tflint --recursive --config "${CI_PROJECT_DIR}/.tflint.hcl" --format compact --minimum-failure-severity=warning

gitleaks:
  stage: lint
  variables:
    GIT_STRATEGY: clone   # a fresh clone for this job...
    GIT_DEPTH: "0"        # ...with the FULL history: a secret in any old commit counts
  script:
    - gitleaks version
    - gitleaks git . --redact --no-banner --verbose
```

No `only:` on these jobs: they run on every branch (that's what made the drills possible).

### `pve-01` `.tflint.hcl`

```hcl
# tflint settings for pve-01. Docs: task-22 (CI quality gates)
plugin "terraform" {
  enabled = true
  preset  = "recommended" # the rules HashiCorp considers essential; "all" adds style rules
}
```

### Module repos

`.tflint.hcl`:

```hcl
# tflint settings for this module. Shared code: the strict "all" preset.
plugin "terraform" {
  enabled = true
  preset  = "all"
}
```

`.gitlab-ci.yml`, stage `check` (next to `fmt`, `validate`, `test`):

```yaml
tflint:
  stage: check
  script:
    - tflint --version
    - tflint --format compact --minimum-failure-severity=warning

gitleaks:
  stage: check
  variables:
    GIT_STRATEGY: clone
    GIT_DEPTH: "0"
  script:
    - gitleaks version
    - gitleaks git . --redact --no-banner --verbose
```

No new module version: nothing a caller downloads changed (`.tflint.hcl` and CI files aren't packaged).

### Tools

| Tool | Version | PC | Runner |
|---|---|---|---|
| tflint | 0.66.0 (bundled `ruleset.terraform` 0.17.0) | `C:\terraform\tflint.exe` | `/usr/local/bin/tflint` |
| gitleaks | 8.30.1 | `C:\terraform\gitleaks.exe` | `/usr/local/bin/gitleaks` |
| trivy | latest at install | `C:\terraform\trivy.exe` | not installed |

All verified against the release's checksum file before installing; the runner copies checked as the `gitlab-runner` user.

### Commits

| Repo | Change |
|---|---|
| `pve-01` | `ci: lint stage with a repo-wide terraform fmt check` |
| `pve-01` | `chore(vms): remove unused lxc_password variable from VM stacks (found by tflint)` |
| `pve-01` | `ci: tflint gate (terraform ruleset, recommended preset) in the lint stage` |
| `pve-01` | `ci: gitleaks secret scan over the full history; reviewed findings recorded` |
| `terraform-proxmox-lxc` | `ci: tflint gate (terraform ruleset, all preset)` (`2c5ba63`), `ci: gitleaks secret scan over the full history` |
| `terraform-proxmox-vm` | `ci: tflint gate (terraform ruleset, all preset)` (`cf958cd`), `ci: gitleaks secret scan over the full history` (`88ecbad`) |

The VM stack change reaches `staging` and `prod` at the next promotion.

---

## Mistakes and Lessons

| What happened | Lesson |
|---|---|
| The `.tflint.hcl` content was pasted into PowerShell, then the PowerShell command into the file | File content goes in the editor, commands in the terminal. The error messages pointed to it: `:` in line 1 = `cd C:\...`, single quotes = `@'`, `\|` = the pipe. |
| My first two explanations of the commit counts were wrong | Say when a guess is a guess. Test with a measurement, and prove behaviour with a drill rather than arguing about numbers. |
| Trivy's clean report | A security scan that knows nothing about your platform reports `0`. Check what a tool **can** see before trusting its green. |
| The first version of these docs wrote the fake drill token out in full; `gitleaks` failed `main` on the docs commit | The gate can't tell fake from real, and shouldn't. Never put a token-shaped string in a file: build drill values at run time. |
| The Task 21 docs were still uncommitted when Task 22 started | `git status` at the start of a task: commit or finish the last one's leftovers first. |

---

## Not done (Parking Lot)

- **Own policy checks** (policy as code: OPA/Conftest, or custom tflint rules): e.g. every prod container has `protection = true`, every container joins `base`.
- Old binaries from the Terraform upgrade (`terraform-1.15.3`) can be deleted once 1.17.3 has run for a while.
