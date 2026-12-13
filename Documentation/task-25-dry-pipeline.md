# Task 25: DRY Pipeline and Runner Concurrency

**Status:** ✅ Done
**Scope:** `pve-01` `.gitlab-ci.yml`, runner CT 3000 (size, `concurrent`), Proxmox host memory
**Goal:** Write the job logic once, make a new stack a few lines of CI, and make pipelines fast without changing what they do.

---

## Summary

| | Before | After |
|---|---|---|
| `.gitlab-ci.yml` | 459 lines, 27 near-identical jobs | **221 lines**: templates + 2 short jobs per stack |
| New stack in CI | ~40 copied lines, names changed in 6 places | **2 jobs, 6 lines** |
| State address | typed in CI (`-backend-config`) **and** in `_backend.tf` | **`_backend.tf` only**, plus a guard that it matches the folder (**proven by drill**) |
| Validate | own job per stack (9) | first command of each plan job |
| Lint | every branch push, not in MRs | **in MR pipelines (gates the merge)** and pushes to `main`; not repeated on staging/prod pushes |
| Push `main` | 18 jobs, 5 min 36 s | **13 jobs, ~1 min** |
| MR into staging/prod | 4 jobs, no lint | 5 jobs (3 lint + 2 plan), ~45 s |
| Push staging/prod (after merge) | 9 jobs | 4 jobs (2 plan + 2 manual apply) |
| Schedules | 5 / 2 / 2 jobs | same |
| Runner CT 3000 | 1 CPU, 1 GiB, `concurrent = 1` | **2 CPU, 3 GiB, `concurrent = 5`** |

Every plan `No changes` after each step; applies on all environments `0 / 0 / 0`.

**Done when:**
- [x] Adding a new stack takes a few lines of CI config instead of a copied block (2 jobs, 6 lines; steps in `runbook-new-stack.md`)

---

## Important Concepts

### Templates with `extends`

A job name starting with `.` is a **hidden job**: GitLab never runs it, it's a template. `extends` copies a template into a job (nested keys like `variables` are merged; lists like `rules` and `script` are replaced).

The file now has three kinds of templates:

| Template | Holds | Used by |
|---|---|---|
| `.terraform` | credentials, `cd`, the state guard, `init` | `.plan`, `.apply` |
| `.plan` / `.apply` | **what** to do | every stack |
| `.rules-<branch>-plan` / `.rules-<branch>-apply`, `.rules-lint` | **when** to do it | every stack / lint job |

A stack only says which folder and which branch:

```yaml
plan-dev-lxc:
  extends: [.plan, .rules-main-plan]
  variables: { TF_ROOT: environments/dev/lxc }
apply-dev-lxc:
  extends: [.apply, .rules-main-apply]
  variables: { TF_ROOT: environments/dev/lxc }
```

Analogy: one fire procedure on the wall; each room only has a sign with its room number.

### One source of truth for the state address

Each stack's `_backend.tf` already contained the full state address (the PC uses it). CI passed the **same** address again with `-backend-config`, so every state name was written twice, and a typo in one place meant PC and CI used different states.

Now CI uses `_backend.tf` too and only supplies credentials through `TF_HTTP_USERNAME` / `TF_HTTP_PASSWORD`. Side effect: values passed with `-backend-config` are saved in `.terraform/` on disk; environment variables aren't, so the job token no longer lands in a file on the runner.

### The state guard

The remaining risk: a stack folder copied to make a new one, with `_backend.tf` still pointing at the old stack's state. The guard derives the expected name from the folder and checks the file before `init`:

```
environments/dev/lxc  ->  dev-lxc  ->  _backend.tf must contain /terraform/state/dev-lxc"
```

**Drill** (`69f410a`, reverted in `2d218cb`): `dev/vms/_backend.tf` pointed at `dev-lxc`. `plan-dev-vms` failed before `init`:

```
Stack environments/dev/vms, expected state dev-vms
ERROR: _backend.tf in environments/dev/vms does not use state 'dev-vms'
```

**Why it matters:** without the guard, dev/vms's code would have been planned against dev-lxc's state. Terraform would have planned to **destroy** Dev-App-01 (in the state, not in the code), and the plan would have been **green**. One apply click would have deleted it. A wrong state doesn't look like an error; it looks like a plan.

### Validate inside plan

`terraform plan` refuses an invalid configuration anyway, so a separate validate job only repeated work (a whole `init` per stack). `terraform validate` is now the first line of each plan job: a syntax error still fails with validate's clear message, one job earlier in the log.

### `rules:` everywhere, and `allow_failure` on manual jobs

All jobs use `rules:` now (no more `only`/`except` mixed in). One trap:

| Manual job written with | `allow_failure` default | Pipeline with an unclicked apply |
|---|---|---|
| `only:` + `when: manual` | `true` | **passed** |
| `rules:` ... `when: manual` | `false` | **blocked** ("manual action required") |

So every apply rule says `allow_failure: true` explicitly. Proven: the first pipeline after the change showed grey gears and **Passed**.

### Lint where it acts as a gate

Before, lint ran on the `main` push but **not in MR pipelines**, and "Pipelines must succeed" only looks at the MR pipeline. A commit that failed gitleaks on `main` could still be promoted with two green plans; the lint on the staging push would then go red **after** the merge.

| Pipeline | Lint |
|---|---|
| push `main` / other branches | yes |
| **MR into staging/prod** | **yes: blocks Merge** |
| push staging/prod (the merge) | no: same code, checked in the MR a minute earlier |
| schedule | no |

### Runner concurrency

`concurrent` in `/etc/gitlab-runner/config.toml` = how many jobs the runner runs at once (it re-reads the file by itself, no restart). Jobs of the same stage run side by side; each stack has its own state and lock, so parallel plans can't collide.

How the number was chosen, with measurements, not guesses:

| | Finding |
|---|---|
| Runner before | 1 CPU, 1 GiB |
| Host | 4 cores, 5.2 GiB, **only 1.3 GiB available** (unneeded VMs running) |
| My estimate | ~250 MB per parallel Terraform job: 5 jobs ≈ 2-2.5 GiB, more than the host could give |
| Host after stopping unneeded VMs | 2.8 GiB available |
| Runner resized | 2 CPU, 3 GiB (limit, not a reservation) |
| Measured, `concurrent = 4`, `free` every 2 s | peak **175 MiB** used |
| Kernel's own record (`/sys/fs/cgroup/memory.peak`, incl. cache, since container start) | **680 MiB**: upper bound |

The estimate was ~5× too high: small states and a provider that mostly waits on the API need little memory. With 680 MiB as the worst case, 5 fit easily in 3 GiB. **`concurrent = 5`**: all plans of a `main` push run in one round.

Why 5 and not 4 for this repo: with 5 plans, 3 and 4 both need two rounds (3+2, 4+1); only 5 does it in one.

Safety: the 3 GiB limit means an out-of-memory kill would happen **inside** the runner, not in other guests such as Prod-App-01. If the stopped VMs come back, recheck the host's available memory.

### Not done on purpose: plan only what changed

`rules: changes:` would plan only stacks whose files changed. Rejected for now: a pipeline then only offers apply buttons for **this** push's changes, so an earlier unapplied change is easy to forget; "changed" is measured against the previous push (retries, new branches and files outside the stack folder behave differently). With ~1-minute pipelines the gain is seconds. Worth it with dozens of stacks or slow plans. The nightly drift check covers every stack either way.

---

## Scenario Reference

| Pipeline | Jobs |
|---|---|
| push `main` | `fmt`, `tflint`, `gitleaks`, 5 × `plan-*` (in parallel), 5 × `apply-*` (manual) |
| MR `main → staging` | 3 lint + `plan-staging-vms`, `plan-staging-lxc` |
| push `staging` (merge) | 2 plan + 2 manual apply |
| MR `staging → prod` | 3 lint + 2 `plan-prod-*` |
| push `prod` (merge) | 2 plan + 2 manual apply |
| schedule `main` / `staging` / `prod` | 5 / 2 / 2 plans (`-detailed-exitcode`) |
| push to another branch | 3 lint |
| `_backend.tf` state ≠ folder | that stack's plan/apply job fails before `init` |
| unclicked apply | pipeline **Passed** |

---

## Implementation

### `.gitlab-ci.yml` (221 lines, all three branches)

```yaml
stages:
  - lint
  - plan
  - apply

.terraform:
  before_script:
    - export TF_HTTP_USERNAME="gitlab-ci-token"
    - export TF_HTTP_PASSWORD="${CI_JOB_TOKEN}" # state API login, never written to disk
    - export TF_TOKEN_gitlab_com="${CI_JOB_TOKEN}" # read private modules from the GitLab registry
    - cd "${TF_ROOT}"
    - |
      STATE_NAME="$(echo "${TF_ROOT#environments/}" | tr '/' '-')"
      echo "Stack ${TF_ROOT}, expected state ${STATE_NAME}"
      if ! grep -q "/terraform/state/${STATE_NAME}\"" _backend.tf; then
        echo "ERROR: _backend.tf in ${TF_ROOT} does not use state '${STATE_NAME}'"
        exit 1
      fi
    - terraform init -reconfigure # CI always starts from a clean folder

.plan:
  extends: .terraform
  stage: plan
  script:
    - terraform validate
    - terraform plan -out=plan.cache
    - |
      terraform show -json plan.cache | jq -r '...counts...' > "${CI_PROJECT_DIR}/plan.json"
  after_script:
    - rm -f "${CI_PROJECT_DIR}/${TF_ROOT}/plan.cache"
  artifacts:
    reports:
      terraform: plan.json

.apply:
  extends: .terraform
  stage: apply
  script:
    - terraform apply -auto-approve

.rules-main-plan:
  rules:
    - if: $CI_COMMIT_BRANCH == "main"

.rules-staging-plan:            # .rules-prod-plan: same with "prod"
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_TARGET_BRANCH_NAME == "staging"
    - if: $CI_COMMIT_BRANCH == "staging"

.rules-main-apply:              # .rules-staging-apply / .rules-prod-apply: same with the branch
  rules:
    - if: $CI_PIPELINE_SOURCE == "schedule"
      when: never
    - if: $CI_COMMIT_BRANCH == "main"
      when: manual
      allow_failure: true

.rules-lint:
  rules:
    - if: $CI_PIPELINE_SOURCE == "schedule"
      when: never
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
    - if: $CI_COMMIT_BRANCH == "staging" || $CI_COMMIT_BRANCH == "prod"
      when: never
    - if: $CI_COMMIT_BRANCH
```

`default`, global `variables` and the Task 24 `workflow:` block are unchanged. Lint jobs: `extends: .rules-lint`. Stacks: two jobs each, as shown above. The full file is in the repo.

### Runner (CT 3000)

| Setting | Value |
|---|---|
| Proxmox UI → Resources | 2 cores, 3072 MiB memory (swap unchanged) |
| `/etc/gitlab-runner/config.toml` | `concurrent = 5` (was `1`) |

### Commits and MRs

| What | ID |
|---|---|
| `docs: Task 24 docs` | `2ecbc14` |
| `ci: templates with extends, state from _backend.tf with a guard, validate inside plan` | `1dc8cdb` |
| Drill / revert | `69f410a` / `2d218cb` |
| `ci: lint gates MRs before merge; not repeated on staging/prod pushes` | on `main` |
| Promotions | MRs up to `!19` (staging, merged as `20dc4d2e`) and `!20` (prod, merged as `27f2fee6`), all `0 / 0 / 0` |

---

## Mistakes and Lessons

| What happened | Lesson |
|---|---|
| My memory estimate per Terraform job (~250 MB) was ~5× too high | Measure before sizing. `free` sampling gives a lower bound, `memory.peak` an upper bound; decide between them. |
| "5 because it's faster" vs. "4" | Count the rounds: with 5 plans, 3 and 4 both take two. The useful step was 5. |
| The host had only 1.3 GiB free | Check the host before giving a guest more: an LXC memory value is a limit, and real memory comes from the host. |
| The file was rewritten, so `git diff` couldn't show "only the intended lines" (Task 24's check) | For a rewrite, check behaviour instead: Pipeline editor **Validate** (simulation) before committing, a job-by-job simulation of every pipeline kind, then `No changes` in every plan after the push. |
| Prod MR `!20` got "This reverts commit aca4caf3." as its description | GitLab pre-fills the description from the latest commit. Replace it with the change and the expected plan. |

---

## Not done (Parking Lot)

- **`rules: changes:`** (plan only changed stacks): parked, see above.
- **Provider cache on the runner** (`TF_PLUGIN_CACHE_DIR`): with 5 parallel `init`s now, Terraform's warning about concurrent cache use applies. Only with a lock-safe setup.
- **Host memory:** 5.2 GiB total. If the stopped VMs are needed again, recheck `free -h` on the host before the next pipeline-heavy day; long term, more RAM in the host.
- **Parallel matrix** (`parallel: matrix:`): one job definition for all stacks of a branch (a new stack = 1 line). Not used: job names become `plan-main: [environments/dev/lxc]`, harder to read in emails and lists.
