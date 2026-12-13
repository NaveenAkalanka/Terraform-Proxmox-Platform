# Task 24: Drift Detection

**Status:** ✅ Done
**Scope:** `pve-01` (`.gitlab-ci.yml`, pipeline schedules), all stacks on `main`, `staging`, `prod`
**Goal:** Notice, without anyone asking, when the real Proxmox no longer matches Git.

---

## Summary

| Part | Result |
|---|---|
| Alarm | `workflow:` rule sets `TF_CLI_ARGS_plan="-detailed-exitcode"` **only in scheduled pipelines**: any plan with changes exits `2` and fails its job |
| Plan-only at night | lint, validate and apply are kept out of scheduled pipelines (`except: [schedules]` / `when: never`). `main`: 18 jobs → **5** (7 min 49 s → 1 min 39 s); staging/prod: 9 → **2** |
| Schedules | 3, one per branch, each checking its own environments with its own code: `main` 04:30 (dev + mgmt), `staging` 04:45, `prod` 05:00, UTC |
| Alert | GitLab's "Failed pipeline" email to the schedule owner, naming the red job |
| Drill | Dev-App-01 (118) memory changed by hand 512 → 1024 MiB: `plan-dev-lxc` red with `dedicated = 1024 -> 512`, email received, undone by an apply, re-run green |
| Timer | the 04:30 `main` run started by itself |
| Local branches | local `staging` and `prod` deleted: `git fetch origin` + `origin/staging` / `origin/prod` are enough to look at them |

**Done when:**
- [x] A manual change in the Proxmox UI is caught by the next scheduled run (Dev-App-01 memory, pipeline `#2145705433`)

---

## Important Concepts

### What drift is

**Drift** = the real infrastructure no longer matches the code. Someone changed RAM in the UI, stopped a container, toggled a firewall option. Before this task, you'd only see it the next time you planned that stack, possibly weeks later and mixed up with your own change.

Analogy: a night guard who walks through the building with the floor plan and reports every door that isn't where the plan says. He doesn't fix anything. He reports.

### Why a normal plan can't be an alarm

| `terraform plan` | No changes | Changes | Error |
|---|---|---|---|
| normal | exit `0` | exit `0` | exit `1` |
| `-detailed-exitcode` | exit `0` | exit **`2`** | exit `1` |

Only with `-detailed-exitcode` does "changes found" make the job fail. The runner then reports `ERROR: Job failed: exit status 1` for any failing script line: Terraform's own `2` isn't shown separately. The difference shows in the log: **`Plan: ...` = drift, `Error: ...` = broken check**.

### Why only at night (and not on every push)

On a push, a plan **should** show changes: that's the change you're about to apply. With `-detailed-exitcode` there, every real change would fail its own plan, the apply stage would be skipped, and nothing could ever be applied.

So the flag is switched on per pipeline type, not per job:

```yaml
workflow:
  rules:
    - if: $CI_PIPELINE_SOURCE == "schedule"
      variables:
        TF_CLI_ARGS_plan: "-detailed-exitcode"
    - when: always
```

- `TF_CLI_ARGS_plan`: Terraform adds this environment variable's contents to every `terraform plan`. No job had to change.
- `- when: always`: without it, a `workflow:` block **stops every other pipeline** (pushes, MRs) from being created. The first push after adding the block proved it (18 jobs, as before).

### Plan-only at night

| Job | At night? | Why |
|---|---|---|
| plan | **yes** | the only job that looks at something that can change between pushes: the real Proxmox |
| validate, lint | no | they check the **code**, and the code only changes on a push, which already ran them |
| apply | no | a report must not have buttons that change things. A night guard's checklist doesn't come with the master keys. |

Even before this change, apply in a scheduled pipeline was close to harmless: it can only be clicked when every plan was green (nothing to apply), and a red plan skips it. Plan-only makes it impossible, and the nightly run is 5× shorter.

### One schedule per branch

A schedule runs the `.gitlab-ci.yml` **of its target branch**, with that branch's code, and the existing `only:` / `rules:` pick the stacks:

| Schedule | Branch | Plans | Against |
|---|---|---|---|
| `Drift check: dev + mgmt (main)` | `main` | dev/vms, dev/lxc, mgmt/vms, mgmt/lxc, mgmt/firewall | each stack's state |
| `Drift check: staging` | `staging` | staging/vms, staging/lxc | staging state, staging's code |
| `Drift check: prod` | `prod` | prod/vms, prod/lxc | prod state, prod's code |

That's also why the CI change had to be **promoted** before the staging/prod schedules could use it.

### What red means, and what to do

| Red because | Example | Fix |
|---|---|---|
| **Reality moved** (true drift) | RAM changed in the Proxmox UI | undo it with an apply, **or** keep it: write it into the code |
| **Code moved, reality didn't** | pushed, apply forgotten | apply. Not drift, but Git and Proxmox disagree, so the alarm is right. |
| **Error** (`Error:` in the log) | Proxmox down, stale lock, expired token | fix the cause, re-run |

The decision (undo or keep) is a person's, made in the morning. That's why the night pipeline only reports. Steps: `runbook-drift.md`.

### What drift detection can't see

A nightly plan only compares what Terraform **manages**. Green means "everything Terraform owns matches Git", not "nobody touched Proxmox".

| Not seen | Example |
|---|---|
| Machines not in Terraform | anything built by hand and never imported |
| Settings the code doesn't set | a field the module never sets (e.g. Notes) |
| Attributes in `ignore_changes` | `device_passthrough` in the LXC module |
| What happens **inside** a guest | packages, files, users (configuration management, not Terraform) |

What **is** seen: a managed container deleted by hand (the plan wants to create it again).

### Local mirrors aren't needed

Since Task 23 you never commit on `staging`/`prod`, so the local branches only drifted out of date (twice in this task the log showed an old commit because `git fetch` hadn't run). Deleted with `git branch -d staging prod`: only the PC's copies, and `-d` refuses if anything isn't on GitLab. To look at them: `git fetch origin`, then `origin/staging` / `origin/prod`.

---

## Scenario Reference

| Situation | Result |
|---|---|
| Push to `main` | as before: 18 jobs (lint, validate, plan, manual apply) |
| MR into staging/prod | as before: validate + plan of the target |
| Scheduled run, nothing changed | plan jobs green, no email |
| Scheduled run, hand change | that stack's plan red (`Plan: ...`), email "Failed pipeline" |
| Scheduled run, pushed but not applied | red, same as drift: apply it |
| Scheduled run, Proxmox unreachable | red with `Error:`: a broken check, not drift |
| ▶ Run on a schedule | runs it now; the timer is unaffected |
| Change outside Terraform's view | not detected |

---

## Implementation

### `.gitlab-ci.yml` (all three branches)

```yaml
# Drift detection (Task 24): in scheduled pipelines every `terraform plan` also gets
# -detailed-exitcode, so a plan that finds ANY change exits 2 and fails the job.
# Push and MR pipelines are unchanged (the last rule lets them run as before).
workflow:
  rules:
    - if: $CI_PIPELINE_SOURCE == "schedule"
      variables:
        TF_CLI_ARGS_plan: "-detailed-exitcode"
    - when: always
```

Every lint, `only:`-validate and apply job:

```yaml
  except:
    - schedules
```

The 4 staging/prod validate jobs (they use `rules:`, which can't be mixed with `except:`), as the first rule:

```yaml
  rules:
    - if: $CI_PIPELINE_SOURCE == "schedule"
      when: never
    - if: $CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_TARGET_BRANCH_NAME == "staging"
    - if: $CI_COMMIT_BRANCH == "staging"
```

The 9 plan jobs are unchanged: they are the drift check.

### Schedules (Build → Pipeline schedules)

| Description | Cron | Timezone | Target |
|---|---|---|---|
| Drift check: dev + mgmt (main) | `30 4 * * *` | UTC | `main` |
| Drift check: staging | `45 4 * * *` | same | `staging` |
| Drift check: prod | `0 5 * * *` | same | `prod` |

No variables, Activated. Owner: the maintainer (runs with their permissions, so it gets the protected variables on the protected branches; the failure email goes to them).

### Commits and MRs

| What | ID |
|---|---|
| `ci: drift detection, plans fail on any change in scheduled pipelines` | `ebab741` |
| `ci: scheduled pipelines are plan-only (no lint, validate or apply)` | `4c2c355` |
| Promotions | MRs `!14` to `!17`, all `0 / 0 / 0`; prod ends at `f8b4ff1` |
| Drill | scheduled `#2145705433` (red), fix `apply-dev-lxc` in branch pipeline `#2145502168`, re-run `#2145847921` (green) |

---

## Mistakes and Lessons

| What happened | Lesson |
|---|---|
| Regex find-and-replace in `.gitlab-ci.yml`: the Replace text had 3 spaces before `stage: lint` and 1 before `when: manual` (8 of 9 apply jobs). The Problems panel turned red. | A missing space in YAML is invisible and changes the meaning. Fixed by `git restore` and a complete, checked file, then **`git diff --stat` showing the expected count (42 insertions, 0 deletions)** before committing. |
| `git log ... prod` showed an old commit, twice | Without `git fetch`, the PC doesn't know about merges made on GitLab. Solved for good by deleting the local mirrors. |
| Applies clicked in scheduled pipelines | Harmless (0 changes), but a report pipeline isn't the place to change things. Now impossible: schedules are plan-only. |
| "Green" after the first scheduled run | A plan with no changes is green with or without `-detailed-exitcode`. Only the drill proved the alarm can ring. |

---

## Not done (Parking Lot)

- **Runner concurrency** (`concurrent` in `config.toml`): plans in the same stage side by side. Task 25.
- **Push pipelines faster:** validate merged into plan; plan only stacks whose files changed (`rules: changes:`). Task 25.
- **Provider cache on the runner** (`TF_PLUGIN_CACHE_DIR`): Terraform warns it isn't safe for parallel `init`s. Careful, after concurrency.
- **Alerts beyond email:** e.g. a phone notification (ntfy, Telegram) from a failed scheduled job.
- **Unmanaged machines** aren't drift-checked: importing them (Task 11 pattern) would bring them in.
- **Module repos** have no scheduled pipeline. A weekly run would catch a new provider release breaking the modules before an upgrade does.
