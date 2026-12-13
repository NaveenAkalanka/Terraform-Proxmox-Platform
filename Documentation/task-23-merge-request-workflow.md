# Task 23: Merge Request Workflow

**Status:** ✅ Done
**Scope:** `pve-01` (`.gitlab-ci.yml`, merge request settings, protected branches), `jq` on the runner
**Goal:** Promote changes to `staging` and `prod` only through merge requests, with the Terraform plan of the **target** environment visible before anyone clicks Merge.

---

## Summary

| Part | Result |
|---|---|
| MR pipelines | staging/prod `validate` + `plan` jobs switched from `only:` to `rules:`: they run in an MR **into** that branch and on a push to it |
| Plan in the MR | each plan job writes a counts-only report (`plan.json`), shown in the MR's **Terraform** widget: "0 to add, 0 to change, 0 to delete" |
| Plan file | `plan.cache` (can contain secrets) is never uploaded and is deleted by `after_script` |
| Merge settings | Merge commit (kept), squash **Do not allow**, "Delete source branch" default **off**, **Pipelines must succeed** on |
| Branch protection | `staging` and `prod`: push = **No one**, merge = Maintainers. **Proven by drill** (direct push rejected). |
| Old MRs | `!9` and `!10` (2 months old, never used) closed |
| Real promotion | LXC module `1.0.0 → 1.1.1` for staging-web-01 and Prod-App-01: MR `!12` (main → staging) and `!13` (staging → prod), plan read, merged, applied. `0 / 0 / 0` everywhere, as predicted. |
| Runner | `jq` 1.7 installed from Ubuntu's repository (apt checks signatures) |

**Done when:**
- [x] Direct pushes to `staging` and `prod` are blocked (drill: `remote: GitLab: You are not allowed to push code to protected branches on this project.`)
- [x] Each MR shows the Terraform plan before it's merged (`!12`: `plan-staging-lxc` / `plan-staging-vms`; `!13`: `plan-prod-lxc` / `plan-prod-vms`)

---

## Important Concepts

### Before and after

| | Before (Tasks 09-22) | After |
|---|---|---|
| How a change reached staging | `git merge main` on the PC, `git push origin staging` | MR `main → staging`, click Merge |
| When the staging plan appeared | **after** the push: the change was already on the branch | **before** the merge, in the MR |
| Who could write to `staging`/`prod` | anyone with push rights, any time | nobody directly; only a merged MR with a green pipeline |

Analogy: before, you walked into the server room, made the change, then checked the logbook. Now you file a change request with the exact plan attached, someone reads it, and only then is the door opened.

### Push rights vs merge rights

Protected branches have two separate permissions:

| Column | Means | `staging` / `prod` now |
|---|---|---|
| Allowed to merge | the Merge button on an MR (after merge checks pass) | Maintainers |
| Allowed to push and merge | `git push` straight to the branch, any time | **No one** |

After the change, your own `git push origin staging` was rejected, but 25 minutes later GitLab wrote the merge commit to `staging` on your behalf. Same branch, different door.

### Which code an MR pipeline plans

An MR pipeline runs the **source** branch's code (on GitLab Free; "merged results" pipelines are a paid feature) against the **target** environment's state:

| MR | Code | State | Answers |
|---|---|---|---|
| `main → staging` | `main` | `staging-lxc`, `staging-vms` | what will change in staging if I merge? |
| `staging → prod` | `staging` | `prod-lxc`, `prod-vms` | what will change in prod if I merge? |

That's only accurate if the target never has changes the source doesn't. With pushes to `staging`/`prod` blocked, that's now guaranteed.

### Why `rules:` and not `only:`

Jobs with `only:` (and jobs with neither) **never run in MR pipelines**. That's why dev, mgmt and the lint jobs stayed exactly as they were. The staging/prod `validate` and `plan` jobs needed `rules:` to match MR events:

```yaml
rules:
  - if: $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_TARGET_BRANCH_NAME == "staging"
  - if: $CI_COMMIT_BRANCH == "staging"
```

`only:` and `rules:` can't be mixed in one job. The `apply` jobs kept `only:` + `when: manual`: **nothing is ever applied from an MR**, only from the branch after the merge.

### Protected variables in MR pipelines

The Proxmox credentials are **Protected** variables. GitLab gives them to an MR pipeline only when **both** source and target branches are protected. `main`, `staging` and `prod` all are, so the plan reached Proxmox (`Refreshing state... [id=309]`). An MR from an unprotected branch (e.g. a feature branch) into `staging` would get no credentials and its plan would fail, which also blocks the merge.

### Showing the plan without leaking it

| File | Contains | Where it goes |
|---|---|---|
| `plan.cache` (`terraform plan -out`) | the full plan, including values of sensitive variables | stays on the runner, deleted by `after_script` |
| `plan.json` (summary from `jq`) | three numbers: create, update, delete | uploaded as `artifacts:reports:terraform`, shown in the MR |

The full plan text stays in the job log as before (Terraform already hides sensitive values there). Analogy: the MR gets the delivery note ("3 boxes"), not the contents of the boxes.

### Merge settings, and why

| Setting | Choice | Why |
|---|---|---|
| Merge method | **Merge commit** | Fast-forward would break `main → staging`: `staging` has merge commits `main` doesn't have. |
| Squash | **Do not allow** | Squash turns `main`'s commits into one new commit. Git then doesn't know `staging` has them, and the next promotion conflicts on files nobody touched. Promotion branches need connected history. |
| "Delete source branch" default | **off** | In a promotion MR the source is `main` or `staging`. GitLab would refuse (protected), but the box shouldn't even be offered ticked. |
| Pipelines must succeed | **on** | A plan that fails (typo, validation, Proxmox unreachable) blocks the Merge button. |

### What changed in the history

Prod used to **fast-forward** to staging, so `prod` and `staging` pointed at the same commit. With MRs, prod gets its **own** merge commit:

```
d501095 (prod)    Merge branch 'staging' into 'prod'
5320fd2 (staging) Merge branch 'main' into 'staging'
d5ea3e4 (main)    lxc: move staging and prod to module 1.1.1
```

The **files** are identical (`git diff staging prod` shows nothing); only the history differs. Normal in production.

The MR page shows "The source branch is N commits behind the target branch. **Rebase source branch**". Those N are earlier promotion merge commits that exist only on the target. Harmless. **Never click Rebase** on a promotion MR: it would try to rewrite `main` (or `staging`) on top of the branch it promotes to.

### A promotion carries everything

MR `!12` was opened for a one-line pin, but promoted **16 commits and 29 files**: everything on `main` since the last promotion (Task 20-22 docs, `.gitleaksignore`, the CI change, the pin). The MR's **Changes** tab is the place to check what's actually going: anything under `environments/<target>/` can change infrastructure; docs and templates can't.

### Every merge ends with an apply

Both plans said `No changes`, and the manual applies were run anyway (`0 added, 0 changed, 0 destroyed`). The rule: a merge into `staging`/`prod` is always followed by its apply, so the branch and the real infrastructure never disagree. A no-op apply is the cheapest proof that the loop closes.

---

## The promotion loop

```
PC: commit + push to main
        │
        ▼
MR main → staging ── MR pipeline: validate + plan staging ── read report + Changes
        │ Merge
        ▼
staging branch pipeline ── manual apply staging
        │
        ▼
MR staging → prod ──── MR pipeline: validate + plan prod ──── read report + Changes
        │ Merge
        ▼
prod branch pipeline ── manual apply prod
        │
        ▼
PC: fetch + fast-forward local staging/prod (read-only mirrors)
```

Step-by-step commands and checks: `runbook-promotion.md`.

---

## Scenario Reference

| Situation | Result |
|---|---|
| `git push origin staging` (or `prod`) with a new commit | rejected: `pre-receive hook declined` |
| `git push origin prod` with nothing new | `Everything up-to-date`: Git sent nothing, so the protection was never asked. Proves nothing. |
| Push to `main` | branch pipeline: lint, dev, mgmt. No staging/prod jobs. |
| MR into `staging` | MR pipeline: `validate-staging-*`, `plan-staging-*` only |
| MR into `prod` | MR pipeline: `validate-prod-*`, `plan-prod-*` only |
| MR plan job fails | Merge button blocked (Pipelines must succeed) |
| MR from an unprotected branch into staging/prod | no protected variables → plan fails → merge blocked |
| MR `main → prod` (skipping staging) | against the rules: prod is promoted from `staging` only |
| After Merge | branch pipeline on the target: lint, validate, plan, manual apply |
| "N commits behind ... Rebase source branch" | ignore; never rebase a promotion MR |

---

## Implementation

### `pve-01` `.gitlab-ci.yml` (staging shown; prod is the same with `prod`)

```yaml
# ---- staging/vms ----
# validate + plan run in two places:
#   1. an MR INTO staging: plans main's code against staging's state (before merge)
#   2. a push to staging (the merge itself)
validate-staging-vms:
  <<: *terraform-base
  stage: validate
  variables:
    TF_ROOT: environments/staging/vms
    TF_STATE_NAME: staging-vms
  script:
    - terraform validate
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_TARGET_BRANCH_NAME == "staging"
    - if: $CI_COMMIT_BRANCH == "staging"

plan-staging-vms:
  <<: *terraform-base
  stage: plan
  variables:
    TF_ROOT: environments/staging/vms
    TF_STATE_NAME: staging-vms
  script:
    - terraform plan -out=plan.cache
    # counts only (create/update/delete) for the MR widget. plan.cache can hold secrets: never uploaded
    - |
      terraform show -json plan.cache | jq -r '([.resource_changes[]?.change.actions?] | flatten) | {"create": (map(select(. == "create")) | length), "update": (map(select(. == "update")) | length), "delete": (map(select(. == "delete")) | length)}' > "${CI_PROJECT_DIR}/plan.json"
  after_script:
    - rm -f "${CI_PROJECT_DIR}/${TF_ROOT}/plan.cache"
  artifacts:
    reports:
      terraform: plan.json
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_TARGET_BRANCH_NAME == "staging"
    - if: $CI_COMMIT_BRANCH == "staging"

apply-staging-vms:
  <<: *terraform-base
  stage: apply
  variables:
    TF_ROOT: environments/staging/vms
    TF_STATE_NAME: staging-vms
  script:
    - terraform apply -auto-approve
  when: manual
  only:
    - staging
```

Notes:
- `after_script` runs in a new shell from the project folder (not `TF_ROOT`), hence the full path. It also runs when the script fails.
- A replacement (`-/+`) counts once in `create` and once in `delete`.

### GitLab settings

| Where | Setting |
|---|---|
| Settings → Merge requests → Merge method | Merge commit |
| Settings → Merge requests → Merge options | "Enable Delete source branch option by default": off |
| Settings → Merge requests → Squash | Do not allow |
| Settings → Merge requests → Merge checks | Pipelines must succeed: on; Skipped pipelines are considered successful: off |
| Settings → Repository → Protected branches | `main`: merge + push Maintainers. `staging`, `prod`: merge Maintainers, push **No one**. Force push off on all three. |

### Runner

```bash
apt update && apt install -y jq    # jq-1.7
```

### Commits and MRs

| What | ID |
|---|---|
| `ci: plan staging/prod in merge request pipelines with Terraform report` | `f245bb5b` (main) |
| `lxc: move staging and prod to module 1.1.1` | `8a8e4965` (main) |
| MR `!12` Promote to staging: LXC module 1.1.1 | MR pipeline `#2140115380`, merged as `a2f27870`, branch pipeline `#2140139904` |
| MR `!13` Promote to prod: LXC module 1.1.1 | MR pipeline `#2140176215`, merged as `dd9b9fb` |
| Drill commit (local only, rejected, then reset) | `a6bbed8` |

---

## Mistakes and Lessons

| What happened | Lesson |
|---|---|
| I listed the merge settings but forgot squash; it came one step later | Promotion branches need connected history: check squash along with the merge method. |
| `git push origin prod` after the staging drill: `Everything up-to-date` | A push with nothing new never reaches the server's checks. To test a lock, push a commit (an empty one is enough: `--allow-empty`). |
| "16 commits, 29 files" for a one-line change | Promotion moves everything since the last one. Read the Changes tab, not just the title. |
| GitLab offered "Rebase source branch" | Not every button on an MR page is meant for this workflow. Rebase belongs to feature branches, never to promotion MRs. |

---

## Not done (Parking Lot)

- **`main` MR-only with feature branches.** In a team, nobody pushes straight to `main` either. Fine for a solo lab now.
- **Hotfix path.** Real teams sometimes allow a hotfix branch with an MR straight into `prod`, then merge it back into `main`. Not needed in the lab: a prod fix goes main → staging → prod.
- **mgmt on LXC `1.1.1`.** Mgmt-Ansible-01 and Mgmt-Jump-01 are still on `1.0.0`; mgmt applies from `main`, outside promotion.
- **Renovate** (or similar) to open version-bump MRs. The MR workflow it needs now exists.
- **Approvals.** The MR shows "Approval is optional": required approvals are a paid GitLab feature. With a second person on the team, a required approval for `prod` is the next layer.
