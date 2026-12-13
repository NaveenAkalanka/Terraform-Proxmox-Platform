# Runbook: Promoting Changes (main → staging → prod)

How a change reaches `staging` and `prod` since Task 23: through merge requests only. Direct pushes to `staging` and `prod` are blocked.

**Background:** `task-23-merge-request-workflow.md`
**Version bumps** (what to change before promoting): `runbook-module-release.md`, `runbook-version-management.md`

---

## The rules

| # | Rule |
|---|---|
| 1 | From the PC, push to **`main` only**. |
| 2 | `staging` and `prod` change only through a merged MR: `main → staging`, then `staging → prod`. Never `main → prod`. |
| 3 | **Read the plan before you merge.** The Terraform report must match what the MR description says. |
| 4 | Every merge is followed by the **manual apply** on the target branch pipeline. |
| 5 | No local `staging` / `prod` branches (deleted in Task 24). To look at them: `git fetch origin`, then `origin/staging` / `origin/prod`. |
| 6 | Never click **Rebase source branch** on a promotion MR. Never tick Squash or Delete source branch. |
| 7 | **Scheduled pipelines are drift reports** (plan only, no apply). Never fix from them: `runbook-drift.md`. |

---

## A. Before you start

On the PC, in `C:\src\pve-01`:

```powershell
git status
git fetch origin
git checkout main
git merge --ff-only origin/main
```

`git status` must be clean: finish or commit leftovers first.

---

## B. Change and push to `main`

1. Make the change on `main` (for a module bump: the `version` line in `environments/staging/...` and `environments/prod/...`)
2. Commit and push:

```powershell
git add <files>
git commit -m "<what and where>"
git push origin main
```

3. Wait for the `main` pipeline to be green (lint, dev, mgmt). Staging/prod aren't planned here.

---

## C. Promote to staging

1. **Code → Merge requests → New merge request**
2. Source `main`, target `staging` → **Compare branches and continue**
3. Title: `Promote to staging: <change>`
4. Description: what changes and the **expected plan** (e.g. `Expected plan: no changes` or `1 to change: memory of staging-web-01`). GitLab pre-fills it from the latest commit message (e.g. "This reverts commit ..."): replace it.
5. **Create merge request**
6. **Changes** tab: list the files under `environments/staging/`. Only those can change staging. A promotion carries **everything** on `main` since the last one.
7. Wait for the MR pipeline (6 jobs: `fmt`, `tflint`, `gitleaks`, `plan-staging-vms`, `plan-staging-lxc`, `plan-summary`). Lint runs here, so a formatting problem or a secret blocks the merge.
8. Job **`plan-summary`**: one row per stack with ADD / CHANGE / DESTROY / **REPLACE** / **FORGET**, and a warning line if anything is destroyed or replaced. Unlike the MR's **Reports** tab (counts add/change/delete only), it shows forgets and replacements.
9. For any stack with changes, open its **Full log** and read the plan itself. Also read the log when the change involves a `removed` or `moved` block (e.g. a module bump): the report counts only add/change/delete, so a "will no longer be managed" forget shows as `0 / 0 / 0`, even if it forgot something important. The log also shows which token the job used: `Environment staging, Proxmox token automation@pve!staging` (Task 27).
10. If it matches the description: **Merge**. If not: don't merge. Fix on `main` and push; the MR pipeline reruns.
11. **Build → Pipelines**: the `staging` branch pipeline (4 jobs: 2 plans, 2 manual applies; no lint, it ran in the MR). When the plans are green, run ▶ `apply-staging-lxc` and ▶ `apply-staging-vms`
12. Check each apply log: `Apply complete! Resources: ...` matches the plan

---

## D. Promote to prod

Only after staging has been applied and works.

Same as C, with:
- Source **`staging`**, target **`prod`** (not `main`: prod gets exactly what staging ran)
- Title: `Promote to prod: <change>`
- Description: change, `Tested on staging (<result>)`, expected plan
- MR pipeline: 3 lint + `plan-prod-vms`, `plan-prod-lxc` + `plan-summary`; after the merge ▶ `apply-prod-lxc`, ▶ `apply-prod-vms`

---

## E. Look at the result from the PC (optional)

There are no local `staging` / `prod` branches to update (deleted in Task 24: you never commit on them). To see what GitLab has:

```powershell
git fetch origin
git --no-pager log --oneline -3 origin/prod
```

The top line is GitLab's merge commit `Merge branch 'staging' into 'prod'`. Without `git fetch`, `origin/prod` shows what the PC last heard, not what GitLab has now.

After a promotion GitLab may show a banner **"You pushed to prod ... Create merge request"**. The merge commit is recorded as your push (you clicked Merge). Close the banner; never open an MR **from** `prod`.

---

## What you'll see on an MR page

| On the page | Meaning | Action |
|---|---|---|
| "N commits and 1 merge commit will be added" | everything since the last promotion | check the Changes tab |
| "The source branch is N commits behind the target branch. **Rebase source branch**" | earlier promotion merge commits exist only on the target | ignore. **Never rebase.** |
| Merge options section empty | no "Delete source branch" (protected source), no Squash (disabled) | correct |
| "Approval is optional" | required approvals are a paid feature | nothing |
| Merge button greyed out | the MR pipeline failed or is still running | read the failed job: a lint job (fix on `main`, push) or a plan job |

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `git push origin staging` → `You are not allowed to push code to protected branches` | working as intended | open an MR (section C) |
| MR into staging/prod has **no** pipeline | `.gitlab-ci.yml` on the source has no `rules:` for that target (e.g. an old branch) | promote from `main`/`staging` only; check the jobs' `rules:` |
| MR plan fails reaching Proxmox (empty endpoint, auth error) | source branch isn't protected, so the pipeline got no protected variables | promote from `main` or `staging` only (both protected) |
| MR plan fails with `jq: command not found` | runner rebuilt without `jq` | on the runner: `apt update && apt install -y jq` |
| Terraform report missing, job green | `plan.json` not written (the `jq` line didn't run) | open the job log, check the `terraform show -json` line |
| `plan-summary` says `No plan results in this pipeline` | plan jobs uploaded no `plan-summary/` artifact (or none ran) | check a plan job's `Uploading artifacts` lines |
| `Error acquiring the state lock` in an MR plan | another job (or the PC) holds the stack's lock | wait for it; if stale, see `task-13-state-operations.md` |
| MR shows a merge conflict | something reached the target that the source doesn't have | don't use GitLab's "Resolve conflicts" button (it would merge the target into `main`). Stop and investigate: with pushes blocked, this shouldn't happen. |
| `git log origin/prod` shows an old commit | no `git fetch` since the merge | `git fetch origin` |
| A local `staging` or `prod` branch exists again (e.g. after `git checkout staging`) | Git recreates it from `origin/...` on checkout | look with `origin/staging` instead; delete it with `git branch -d staging` |
| MR `main → prod` was merged by mistake | rule 2 was skipped | prod now has untested code: promote the same change through staging right away |

