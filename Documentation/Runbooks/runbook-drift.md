# Runbook: When the Drift Check Fails

What to do when a "Failed pipeline" email arrives from a nightly drift check (scheduled pipeline, 04:30 / 04:45 / 05:00).

**Background:** `task-24-drift-detection.md`
**Applying and promoting:** `runbook-promotion.md`

---

## The rules

| # | Rule |
|---|---|
| 1 | A scheduled pipeline is a **report**. It has no apply jobs; fix things from a **branch** pipeline or an MR. |
| 2 | **Decide before you fix:** undo the hand change, or keep it and write it into the code. |
| 3 | Reality is never "fixed" by hand to match Git. Either Terraform puts it back (apply), or Git catches up (code change). |
| 4 | After the fix, **re-run the schedule** (▶ Run) and see it green. |

---

## A. Read the failure (2 minutes)

1. Open the email → the pipeline → job **`plan-summary`** (stage `summary`): one row per stack. `CHANGES` = drifted, `ERROR` = the check broke, with the add / change / destroy / replace / forget counts. That tells you in one place **which** stacks to look at.
2. Open the **red** job of each `CHANGES` or `ERROR` stack (e.g. `plan-dev-lxc`: environment `dev`, stack `lxc`) and scroll to the **end** of the log:

| Last lines show | Kind | Go to |
|---|---|---|
| `Plan: X to add, Y to change, Z to destroy.` | a difference | B |
| `Error: ...` | the check itself broke | D |

3. For a difference, read the `~` / `+` / `-` lines. Read them as **"Proxmox says → Git says"**:

```
~ memory {
    ~ dedicated = 1024 -> 512
```

= Proxmox has 1024, Git says 512.

---

## B. Find out why it differs

| Question | How |
|---|---|
| Was code pushed but not applied? | **Build → Pipelines**: the last branch pipeline on that branch. Is its apply job still a grey gear (never run)? |
| Was something changed by hand? | Proxmox UI → the machine → **Task History**: who changed what, and when |
| Was it Proxmox itself? (upgrade, restore, HA move) | Proxmox **Tasks** log on the node, around the time of the change |

---

## C. Fix it

### C1. Code pushed but not applied

Run the missing apply in the branch pipeline (dev/mgmt: latest `main` pipeline; staging/prod: the branch pipeline after the merge). Then re-run the schedule.

### C2. Hand change: undo it

The change was a mistake, a test, or unknown, and Git is right.

1. **Build → Pipelines**: the latest **branch** pipeline (no "Scheduled" label) of the branch:

| Environment | Branch pipeline |
|---|---|
| dev, mgmt | `main` |
| staging | `staging` |
| prod | `prod` |

2. ▶ the stack's **apply** job (e.g. `apply-dev-lxc`). It plans fresh when it runs.
3. Log: the same `~` lines as the drift report, then `Apply complete! Resources: 0 added, 1 changed, 0 destroyed.`
4. Check in the Proxmox UI that the value is back.

For **prod**: read the apply job's plan output before it runs (it's at the top of its log). If it shows anything beyond the drift you expected, cancel the job.

### C3. Hand change: keep it

The change was needed (e.g. a container really needs more RAM), and Git must catch up.

1. On the PC, on `main`: change the value in the stack file (e.g. `memory = 1024`)
2. Local plan: `No changes` expected (code now matches reality)
3. Commit (`fix(dev): keep Dev-App-01 memory at 1024 MiB, changed by hand on <date>`), push
4. dev/mgmt: the `main` pipeline plan shows `No changes`. Run the apply anyway (rule from Task 23).
5. staging/prod: promote with MRs (`runbook-promotion.md`). The MR report shows `0 / 0 / 0`.

---

## D. The check itself broke (`Error:`)

| Error | Cause | Fix |
|---|---|---|
| `Error acquiring the state lock` | another job or the PC held the stack's lock at that minute | re-run the schedule. If it repeats, the lock is stale: `task-13-state-operations.md` |
| connection refused / timeout to Proxmox | Proxmox or network down at night | check the host; re-run |
| `401` / authentication failed | API token deleted or rotated | update the environment's `PROXMOX_API_TOKEN` CI/CD variable |
| `403 Permission check failed (...)` | the environment token lacks a right | the error names the path and the right ([task-27](../task-27-per-environment-credentials.md)) |
| `Failed to query available provider packages` / module download fails | registry or internet unreachable | re-run later |
| job stuck **pending** | runner offline | on the runner: `systemctl status gitlab-runner` |

---

## E. Afterwards

1. **▶ Run** the schedule: green
2. If it was a real hand change, note why in the commit message (C3) or tell whoever made it (C2)
3. Same machine drifts again and again? Something keeps changing it: a script, Ansible, a habit. Fix the cause, or (if it's meant to be managed elsewhere) consider `ignore_changes` for that one attribute, with a comment saying why

---

## Managing the schedules

**Build → Pipeline schedules**:

| Action | How |
|---|---|
| Run now | ▶ (doesn't change the timer) |
| Pause (e.g. during maintenance with planned hand changes) | ✏ → untick **Activated**. Remember to tick it again. |
| Change the time | ✏ → Interval (cron, timezone Sri Jayawardenepura) |
| See past runs | **Build → Pipelines**, filter by the **Scheduled** label |

The schedules run with their **owner's** permissions and the failure email goes to the owner. If the owner changes (another account), take ownership in the schedule (✏ → Take ownership) so the protected variables and emails keep working.
