# Runbook: Adding a New Stack

A stack = one folder under `environments/<env>/<name>/` with its own state. Since Task 25 the CI part is two short jobs.

**Background:** `task-25-dry-pipeline.md`
**Module versions to use:** `runbook-version-management.md`
**Promotion to staging/prod:** `runbook-promotion.md`

---

## 1. Pick the names

| Folder | State name (derived, must match) | Deploys from |
|---|---|---|
| `environments/dev/<name>` | `dev-<name>` | `main` |
| `environments/mgmt/<name>` | `mgmt-<name>` | `main` |
| `environments/staging/<name>` | `staging-<name>` | `staging` (promoted) |
| `environments/prod/<name>` | `prod-<name>` | `prod` (promoted) |

The state name is always `<env>-<name>`: the folder path after `environments/`, with `/` replaced by `-`. Use lowercase letters, digits and `-` only.

---

## 2. Create the folder (on `main`)

Copy the closest existing stack (e.g. `environments/dev/lxc` for containers), then:

| File | Change |
|---|---|
| `_backend.tf` | the state name in **all three** addresses: `address`, `lock_address`, `unlock_address` → `.../terraform/state/<env>-<name>` |
| `_provider.tf` | usually nothing |
| `*.tf` (resources) | delete what belonged to the copied stack; add the new resources |
| `.terraform.lock.hcl` | keep it (same provider). If you start without one: `terraform providers lock -platform=windows_amd64 -platform=linux_amd64` |

**Delete the copied stack's machines from the new folder.** Otherwise the new state creates them a second time (name and VMID clashes).

Check that nothing still points at the old state:

```powershell
Select-String -Path environments\<env>\<name>\_backend.tf -Pattern 'state/'
```

All three lines must show `<env>-<name>`.

---

## 3. Plan locally

```powershell
cd C:\src\pve-01\environments\<env>\<name>
..\..\..\load-env.ps1
terraform init
terraform plan
```

A new stack starts with an **empty** state: the plan shows only `+ create` for the new resources. Any `- destroy` means a resource from another stack is in this state: stop and check `_backend.tf`.

---

## 4. Add the two CI jobs

In `.gitlab-ci.yml`, under the environment's section, add (rules by environment: `main` for dev/mgmt, `staging`, `prod`):

```yaml
plan-<env>-<name>:
  extends: [.plan, .rules-<branch>-plan]
  variables: { TF_ROOT: environments/<env>/<name>, TF_ENV: <env> }
apply-<env>-<name>:
  extends: [.apply, .rules-<branch>-apply]
  variables: { TF_ROOT: environments/<env>/<name>, TF_ENV: <env> }
```

| Environment | `<branch>` in the rules | `TF_ENV` |
|---|---|---|
| dev | `main` | `dev` |
| mgmt | `main` | `mgmt` |
| staging | `staging` | `staging` |
| prod | `prod` | `prod` |

**`TF_ENV` is required** (Task 27): it picks the GitLab environment, and so the Proxmox token the job gets. Without it the job gets no `PROXMOX_API_TOKEN` and fails at the first API call; the log line `Environment <env>, Proxmox token automation@pve!<env>` shows what it got. A new **environment** (not just a new stack) also needs its own pool-limited token and a matching environment-scoped `PROXMOX_API_TOKEN` CI/CD variable (Task 27).

The `plan-summary` job picks up the new plan job by itself: nothing to add there.

Save with **Ctrl+K, S** (no YAML auto-format).

---

## 5. Commit, push, apply

```powershell
git --no-pager diff --stat
git add environments/<env>/<name> .gitlab-ci.yml
.\scripts\Check-Repo.ps1          # backend and ci-jobs must PASS and count the new stack
git commit -m "feat(<env>): new stack <name>"
git push origin main
```

Expected for dev/mgmt: a new `plan-<env>-<name>` job in the `main` pipeline. Its log starts with `Stack environments/<env>/<name>, expected state <env>-<name>`, then the same `+ create` plan as locally. Run `apply-<env>-<name>`.

For staging/prod: the jobs appear in the **MR** (`plan-...`) and after the merge (`apply-...`). Promote as usual.

---

## 6. Drift check

Nothing to do: the schedule of the stack's branch runs every plan job of that branch, so the new stack is checked from the next night on.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `ERROR: _backend.tf in environments/<env>/<name> does not use state '<env>-<name>'` | `address` in `_backend.tf` still names the copied stack's state, or a typo | fix the `address` line (and the lock lines) |
| Plan wants to **destroy** existing machines | the stack uses another stack's state (guard bypassed, or local run with a wrong file) | **don't apply.** Fix `_backend.tf`; check the GitLab state list (Operate → Terraform states) |
| Job log: `Proxmox token ` with nothing after it, then an auth error | `TF_ENV` missing or misspelled in the two jobs | add `TF_ENV: <env>` (section 4) |
| New job doesn't appear | wrong `rules-<branch>` template, or the job isn't in the branch's `.gitlab-ci.yml` yet (staging/prod need the promotion) | check `extends`; promote |
| Pipeline editor: `extends ... not found` | template name typo (`.rules-main-plan`, not `.rule-main-plan`) | copy from an existing stack |
| Empty state created on GitLab by mistake | a run with the wrong name before the fix | Operate → Terraform states → delete the empty one (only if it has no resources) |
