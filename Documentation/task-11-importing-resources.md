# Task 11: Importing Existing Resources

## Overview

This task brings resources that were built by hand in the Proxmox UI under Terraform management, without destroying or recreating them. Two deliberately messy resources were imported:

| Resource | ID | Stack | Terraform address |
|---|---|---|---|
| VM `Import-VM` | 20010 | `environments/dev/vms` | `proxmox_virtual_environment_vm.import_vm` |
| LXC `Import-LXC` | 20020 | `environments/dev/lxc` | `proxmox_virtual_environment_container.import_lxc` |

Both were built with features the modules do not support (two disks on different storages, two NICs, `e1000` with `link_down`, numa, 2 sockets, balloon, a mount point, `keyctl`, a rate limit, startup order, custom DNS). That was intentional, to get realistic experience.

**Result:** both resources are in state, `terraform plan` shows no changes, and Proxmox is unchanged apart from one deliberately accepted setting on the VM (`keyboard: en-us`).

---

## Important Concepts

### Local runs vs pipeline runs
"Local" means the PC's terminal, not the runner and not the Proxmox host.

| Command | Local (PC) | Pipeline |
|---|---|---|
| `plan` | Allowed any time. Read only. | Yes |
| `-generate-config-out` | **Must** be local; on the runner the file is lost when the job ends | No |
| `apply` | No | **Always** |

Applying locally records changes in state that aren't in Git, and the next pipeline run undoes them.

Effect of a local `init` and `plan`:

| Where | `init` | `plan` |
|---|---|---|
| Proxmox | Nothing | Read-only API calls |
| GitLab state | Connects, writes nothing | Locks for seconds, reads, unlocks |
| Git repo | Nothing | Nothing until committed |
| PC | `.terraform/` folder | Generated file (if requested) |

If `init` asks to copy or migrate existing state, answer **no** and investigate.

### GitLab plays two separate roles

| Role | Can the PC bypass it? |
|---|---|
| Pipeline (runner executes Terraform) | Yes |
| State storage (HTTP backend) | **No.** Every command against dev/staging/prod reads and locks state in GitLab. |

Only a sandbox stack with a local backend works with no GitLab involvement at all.

### State is a URL, not a file
State lives at a private GitLab API URL, so reading or locking it requires authentication. The runner uses the automatic `CI_JOB_TOKEN`; the PC uses a PAT loaded from `.env`. The error `HTTP remote state endpoint requires auth` means the token is missing, usually because `load-env.ps1` wasn't run in a new terminal.

### Personal Access Token (PAT)
A token a program uses to act as a GitLab user. Limited to selected scopes, has an expiry date, and can be revoked without affecting the account password. Give it the smallest scope that can read and lock state, and a short expiry.

### `.env` is not read automatically
Neither Terraform nor PowerShell reads `.env`. `load-env.ps1` loads it into the current session, and the values disappear when the terminal closes. Add `.env` to `.gitignore` and confirm with `git check-ignore -v .env` before writing any secret into it.

### State lock behavior
- The lock is **per state**, not per pipeline. `dev-vms` and `dev-lxc` can run at the same time.
- The second operation on the same state **fails immediately**; it does not queue. Nothing is damaged. Retry it.
- The error's **Who** line shows who holds the lock. Read it before acting.
- Analogy: a shared Excel file showing "locked for editing by another user".

Local apply while a pipeline job is involved:

| Situation | Result |
|---|---|
| Same state, running at the same moment | Local apply fails with a lock error (`Who: gitlab-runner@...`) |
| Different states | Both run |
| Same state, job **just finished** | Local apply gets the lock and applies the PC's code. If the PC hasn't pulled, it **reverts the pipeline's change.** |

**The lock prevents simultaneous runs. It does not prevent running old code.** Always `git pull` first.

Verifying the lock by hand:
1. GitLab > Operate > Terraform states > `dev-vms` > ⋮ > **Lock**
2. Run `terraform plan` locally and read the `Error acquiring the state lock` message
3. ⋮ > **Unlock**, then run `terraform plan` again

### Finding state
- GitLab: **Operate > Terraform states** (⋮ > Copy Terraform init command gives the full URL)
- `40518273` in the URL is the project ID of `pve-01` (project page or Settings > General)
- The final URL segment (`dev-vms`) is the state name from `_backend.tf` / `TF_STATE_NAME`

### Files in the repo folder vs tracked files
A file sitting in the repo folder isn't part of the repo until it's committed. `git status` lists such files under **Untracked files**.

---

## Scenario Reference

| Scenario | What happens / correct action |
|---|---|
| Runner LXC deleted | Nothing important is lost. Code, state and secrets are in GitLab, VMs are in Proxmox. Pipelines can't run until the runner is rebuilt. |
| `plan` shows `1 to change` | Nothing has changed yet. Only `apply` makes the change. |
| RAM changed in the Proxmox UI | Proxmox disagrees with code and state (drift). `plan` shows it. Decide which is correct: update the code to keep it, or apply to revert it. |
| VM deleted in the Proxmox UI | `plan` shows `+ create`. Apply recreates the shell with blank disks. Data needs Proxmox backups. |
| `.env` stolen | Treat every value in it as exposed: revoke the GitLab token first, then rotate the other credentials. |
| Import block **and** resource block both exist before `-generate-config-out` | Nothing is generated. The plan compares Proxmox against the hand-written block. |
| Plan shows `-/+ ... # forces replacement` during import | Don't apply. Fix the code to match reality and plan again. |
| Local plan and pipeline plan differ | Uncommitted or unpulled local code, different variable values, drift between runs, a different provider version, or a different branch. Stop until they match. |
| Unsure of a resource type name | Check the provider docs or existing code. LXC is `proxmox_virtual_environment_container`. |
| Need to recreate a resource without code changes | `-replace=<address>`. Module resources include the module path. The pipeline can't pass this flag yet. |
| Want to experiment | Use a sandbox with local state. Anything in shared state that isn't in committed code gets destroyed by the next pipeline run. |
| Jobs pending for a long time | Settings > CI/CD > Runners (online?), then the runner itself (`gitlab-runner status`). |
| Lock error, `Who: gitlab-runner`, created hours ago | A job died without releasing the lock. Confirm nothing is running, unlock, run `plan` immediately. |
| State removed, no backup | Import every resource again. With `import {}` blocks still in code, the next plan shows `1 to import`. Never apply after state loss without reading the plan. |
| Lost laptop | Rotate the credentials it held, then install Git and Terraform, clone, recreate `.env`, `terraform init` per stack. |

---

## Part 1: The Mental Model

### Four things, one contractor

| Construction analogy | In this setup | Where it lives |
|---|---|---|
| Blueprint | Terraform code (`.tf` files) | GitLab repo, plus copies on the PC and on the runner during each job |
| Site logbook | **State** | GitLab Terraform state (HTTP backend). Only one copy. |
| The building | VMs and LXCs | Proxmox host |
| Keys to the site | Proxmox API token, LXC password, GitLab token | GitLab CI/CD variables (pipeline) and `.env` (PC) |

The **contractor** is whoever runs Terraform: the GitLab runner or the PC. The contractor holds nothing important. It reads the blueprint, reads the logbook, looks at the building, does the work, updates the logbook, and leaves. What matters is that every contractor uses the same blueprint (same commit) and the same logbook (same state).

### Commands in that picture

| Command | What it does | Changes anything? |
|---|---|---|
| `terraform init` | Downloads the provider, connects to the backend | Only the local `.terraform/` folder |
| `terraform plan` | Compares code, state and Proxmox, writes a to-do list | No. Read only. |
| `terraform apply` | Does the to-do list, updates state | Yes |
| `import {}` block | "This resource already exists. Add it to state." | State, plus whatever the plan says |

### The four mismatches

| Mismatch | Example | Name |
|---|---|---|
| Proxmox differs from code | RAM changed in the Proxmox UI | Drift |
| Exists in Proxmox, not in state | A hand-built VM | Unmanaged resource (fixed by import) |
| In state, gone from Proxmox | VM deleted by hand | Stale state |
| Code changed, not applied | Pushed but apply not run | Pending change |

Drift does not automatically mean "revert". It means "decide which one is correct". If the manual change was right, update the code instead of applying.

**Terraform is not a backup.** If a VM is deleted, Terraform recreates the shell (same spec), not the data. Data needs Proxmox backups.

---

## Part 2: The State

### Where it lives

```
https://gitlab.com/api/v4/projects/40518273/terraform/state/dev-vms
```

| Part | Meaning |
|---|---|
| `api/v4` | GitLab REST API |
| `projects/40518273` | The project ID of `pve-01`. Never changes, even if the project is renamed. Shown on the project page and in Settings > General. |
| `terraform/state` | GitLab's Terraform state feature |
| `dev-vms` | The state name, chosen in `_backend.tf` and `TF_STATE_NAME` in `.gitlab-ci.yml` |

Extra endings: `/lock` (the lock), `/versions/N` (older versions).

**One stack folder = one state name = one URL.** Two stacks must never share a state name.

### How to look at it

- **GitLab UI:** Operate > Terraform states. Shows last update, lock status, and actions: Download JSON, Lock/Unlock, Copy Terraform init command, Remove state. **Never click Remove state.**
- **CLI (read only):** `terraform state list`, `terraform state show <address>`, `terraform state pull`
- `.terraform/terraform.tfstate` on the PC is **not** the state. It only records where the real state is.

**State stores secrets in plain text.** `sensitive = true` only hides values from screen output. Never paste `state pull` output anywhere public.

### Why the PC needs a GitLab token

The state is behind a private GitLab URL. Every `plan` and `apply` must read and lock it, and GitLab requires proof of identity:

| Who | Proof |
|---|---|
| Runner | `CI_JOB_TOKEN`, created automatically for each job, expires when the job ends |
| PC | Personal Access Token (PAT, `glpat-...`) in `.env` as `TF_HTTP_PASSWORD` |

The error `HTTP remote state endpoint requires auth` means the token was missing (usually a fresh terminal without `load-env.ps1`).

### The state lock

Like a shared Excel file showing "locked for editing by ops": one Terraform operation **per state** at a time.

- `Acquiring state lock` = taking the key. `Releasing state lock` = giving it back.
- A second operation on the **same** state fails immediately with `Error acquiring the state lock`, showing **Who** holds it and **Created** when. It does not queue. Retry it later.
- Different states (`dev-vms` and `dev-lxc`) have different locks and never block each other.
- `terraform validate` does not touch state and never locks.

Without a lock, two applies could each read the same state version and overwrite each other's write, leaving a resource in Proxmox that state has forgotten.

**The lock prevents simultaneous runs. It does not prevent running old code.** If the PC applies code that hasn't been pulled, it can revert what the pipeline just applied.

---

## Part 3: Running Terraform Outside the Runner

### Who runs what

| Activity | Runner | PC (shared state) | Sandbox (local state) |
|---|---|---|---|
| `plan` to explore or debug | Yes | Yes | Yes |
| Generate code (`-generate-config-out`) | No (file is lost) | Yes | Yes |
| Normal `apply` | **Always** | No | Yes |
| Experiments with new resources | No | No | Yes |

`apply` belongs in the pipeline because it always runs the latest commit of the correct branch, leaves a log, and can't be out of date.

### Local credentials: `.env` and `load-env.ps1`

`.env` (repo root, **gitignored**):

```
TF_HTTP_USERNAME=<GitLab username>
TF_HTTP_PASSWORD=<GitLab token>
TF_VAR_proxmox_endpoint=https://<proxmox-host>:8006/
TF_VAR_proxmox_api_token=<token id>=<token secret>
TF_VAR_lxc_password=<LXC password>
```

`load-env.ps1` (repo root, committed, contains no secrets):

```powershell
# Loads variables from .env into the current PowerShell session
Get-Content "$PSScriptRoot\.env" | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#')) {
        $name, $value = $line -split '=', 2
        Set-Item -Path "Env:$($name.Trim())" -Value $value.Trim()
    }
}
Write-Host "Loaded .env"
```

Run it at the start of every terminal session: `.\load-env.ps1` from the root, or `..\..\..\load-env.ps1` from a stack folder. Check with:

```powershell
Get-ChildItem Env: | Where-Object Name -like 'TF_*' | Select-Object Name
```

Order matters: `.env` was added to `.gitignore` and verified with `git check-ignore -v .env` **before** any secret was written into it.

**Token setup:** smallest scope that works, short expiry, a clear name. If it leaks: revoke it first, then rotate everything it could reach.

### Custom commands through CI/CD

1. **Put it in code (best):** `import {}` instead of `terraform import`, `moved {}` instead of `state mv`, `removed {}` instead of `state rm` (Task 13).
2. **Pass flags into the pipeline:** Build > Pipelines > Run pipeline with a variable such as `TF_EXTRA_ARGS=-replace=<address>`, read by the apply job. Risky without an allowlist, because anyone who can run pipelines could pass anything. **Not built yet** (Parking Lot).
3. **Dedicated manual jobs** that each do one fixed maintenance task. **Not built yet** (Parking Lot).

`-replace=<address>` recreates a resource from the same code. For module resources the address includes the module path, for example `module.dev_web_01.proxmox_virtual_environment_vm.this`. Get exact addresses from `terraform state list`.

### Sandbox

A stack with no backend block keeps its state as a local file. Nothing else can see or touch it, there is no shared lock, and no pipeline will destroy its resources. Use a reserved VMID range (for example 8800-8899) and gitignore the local state files. (Parking Lot.)

Why not experiment in `dev`: anything in a shared state that isn't in committed code is a target for the next pipeline run, which would destroy it.

---

## Part 4: Disasters and Recovery

| Disaster | Symptom | Lost | Recovery |
|---|---|---|---|
| Runner LXC deleted or broken | Jobs stuck in **pending** | Nothing important | Check Settings > CI/CD > Runners, then the LXC, then `gitlab-runner status`. Rebuild it from its documented setup, register it, delete the dead runner entry, retry jobs. |
| Stuck lock | `Error acquiring the state lock` with an old **Created** time | Possibly half-finished changes | Read the **Who** line. Confirm nothing is running. Unlock (GitLab UI or `terraform force-unlock <LOCK_ID>`). Run `plan` immediately. |
| State damaged or deleted | Plan wants to create existing things or destroy things it shouldn't | The logbook | Restore a previous version, or rebuild by importing every resource (Task 13, Task 26). |
| PC files broken | Errors locally | Only unpushed work | Delete `.terraform/` and `init`, or re-clone. Recreate `.env`. |
| Bad code merged | Pipeline applied something wrong | Possibly data, if something was destroyed | `git revert`, push, let the pipeline apply. Reverting recreates shells, not data. |

**After any state loss, never apply without reading the plan.** With the `import {}` blocks still in the code, the next plan shows `1 to import`. Without them, it would show `+ create`, which would fail or create duplicates.

---

## The Import Process

### Phase by phase

**1. Inspect reality.** `qm config <id>` / `pct config <id>`. Decide module or plain resource. These resources didn't fit the modules, so plain resource blocks were used. Standard builds use modules; one-off snowflakes get plain resources.

**2. Prepare the PC.** `.gitignore`, `.env`, `load-env.ps1`, `terraform init`. Generation must run locally because `-generate-config-out` writes a file that would be lost on the runner.

**3. Write only the import block.**

```hcl
import {
  to = proxmox_virtual_environment_vm.import_vm
  id = "pve-node-01/20010"
}
```

- `to`: the Terraform address, `<resource type>.<name you choose>`. Resource type names come from the provider docs (or existing code). VMs are `proxmox_virtual_environment_vm`, containers are `proxmox_virtual_environment_container`.
- `id`: how the provider finds the real resource. For bpg/proxmox VMs and containers it is `node/vmid`. The format is in the Import section of each resource's provider docs.

**4. Generate the code.**

```powershell
terraform plan -generate-config-out="generated-import-vm.tf"
```

This only generates code for import targets that have **no** resource block. If a resource block already exists, nothing is generated and the plan compares against the hand-written block.

**5. Make the draft valid.** Generated config is a rough draft (see the issues below).

**6. Converge.** Plan until only accepted `+`/`~` lines remain.

| Symbol | Meaning | Action |
|---|---|---|
| `+` | create or add | Check it |
| `~` | update in place | Read what changes |
| `-/+` | destroy and recreate | **Stop.** Fix the code to match reality. |
| `-` | destroy | **Stop.** |

`# forces replacement` marks the attribute causing a replacement.

**7. Tidy and re-prove.** Merge the import block and resource into one file (one file per instance), `terraform fmt`, plan again. After any edit, even cosmetic, the plan must be identical.

**8. Ship through the pipeline.** Stage specific files (never `git add .`), push, compare the pipeline plan with the local plan, then run the manual apply. If the two plans differ, stop: possible causes are uncommitted local code, different variable values, drift between runs, a different provider version, or a different branch.

**9. Verify.** Local `plan` shows `No changes`, and `qm config`/`pct config` is compared line by line with the original. `plan` only compares what the provider models; Proxmox is the ground truth.

### The repeatable recipe

| # | Step | Command / action |
|---|---|---|
| 1 | Inspect | `qm config <id>` / `pct config <id>` |
| 2 | Decide | Module or plain resource? Which stack? |
| 3 | Load keys | `.\load-env.ps1` |
| 4 | Import block only | `to` + `id` |
| 5 | Generate | `terraform plan -generate-config-out=<file>` |
| 6 | Fix until valid | Errors first, then warnings |
| 7 | Converge | Plan until only accepted `+`/`~` remain. Never `-/+`. |
| 8 | Tidy | Merge files, `fmt`, plan again |
| 9 | Ship | Stage specific files, push, compare pipeline plan, apply |
| 10 | Verify | Local plan = No changes, and a `qm`/`pct config` diff |
| 11 | Clean up | Decide on the import block, note gotchas |

---

## VM Import (20010) Details

| Issue | Cause | Fix |
|---|---|---|
| `expected units to be in the range (1 - 262144), got 0` | Proxmox has no `cpuunits` set; generator wrote `0`, which fails validation | Deleted `units = 0` |
| `enabled` attribute deprecated | Generator writes every field | Removed it |
| `attribute "enabled" is required` | `network_device = [{...}]` is attribute syntax, where every field is required | Converted to block syntax `network_device { }` (one block per NIC, in order) |
| `+ keyboard_layout = "en-us"` | `null` means "use the provider default" (`en-us`), but the VM had no keyboard set | Accepted deliberately; wrote `"en-us"` explicitly so the intent is visible |
| Edits not taking effect | VS Code edits not saved | Used PowerShell to edit and `Select-String` to verify |

Result: `Apply complete! Resources: 1 imported, 0 added, 1 changed, 0 destroyed.` The only Proxmox difference is a new `keyboard: en-us` line. `smbios1` UUID and `vmgenid` unchanged, confirming the VM's identity was never touched.

## LXC Import (20020) Details

Generated with no errors (provider 0.114.0). The only plan differences were five `+ timeout_*` values, which are Terraform-side settings and never sent to Proxmox (`Modifications complete after 0s`). `pct config 20020` was identical before and after.

### Provider version and lock file

`dev/lxc` had no committed `.terraform.lock.hcl`, so every `init` (local and runner) picked the newest version allowed by `~> 0.106`. That was 0.114.0, while `dev/vms` was pinned to 0.106.0.

Only `environments/dev/vms/.terraform.lock.hcl` was committed (checked with `git ls-files | Select-String "terraform.lock.hcl"`). `.gitignore` was not blocking them (`git check-ignore` printed nothing).

Fix for `dev/lxc`: pinned to **0.114.0**, not 0.106.0, because an older provider may not be able to read state written by a newer one. **Upgrading a provider is easy; downgrading is risky.**

```powershell
terraform providers lock -platform=windows_amd64 -platform=linux_amd64
```

This adds checksums for both the Windows PC and the Linux runner, so the runner no longer modifies the lock file.

---

## Known Gotchas

| Resource | Gotcha | Rule |
|---|---|---|
| VM 20010 | Proxmox reports `scsi1` as 5632M (5.5 GB); Terraform recorded `size = 5` (whole GB). Plan treats them as equal today. | Don't edit that disk in code. A "resize" to 5 GB would be a shrink, which Proxmox can't do. |
| LXC 20020 | `ip_config` blocks map to network interfaces by position. Reality: eth0 has no IP config, eth1 uses DHCP. Code has one `ip_config` (DHCP), which lines up with eth0. Plan shows no change because the provider collapses what it reads. | Don't change this container's networking through Terraform without checking `pct config` afterwards. |
| LXC 20020 | `template_file_id` is empty. Proxmox doesn't record which template an LXC came from. | If destroyed, Terraform cannot recreate it. **Import gives management, not reproducibility.** |
| Both | Hand-built resources with odd sizes or layouts don't always fit the provider's model. | Always compare `qm`/`pct config` after import, not just `plan`. |

---

## Decisions

| Decision | Reason |
|---|---|
| Plain resource blocks, not module calls | The modules can't describe these resources; adding ~15 variables for one-offs isn't worth it |
| Keep the `import {}` blocks | Records where the resources came from; harmless once in state; re-imports automatically if state is lost |
| Generate locally, apply through the pipeline | The generated file must be reviewed and committed; apply needs the pipeline's guarantees |
| Accept `keyboard_layout = "en-us"` | Console layout only, already effectively en-us; written explicitly to show intent |
| Pin `dev/lxc` to 0.114.0 | Avoid downgrading below the version that last wrote the state |

---

## Files Changed

```
.gitignore                                   + .env
load-env.ps1                                 new
Documentation/task-10-cloud-init-vms.md      new
environments/dev/vms/import-vm.tf            new (import block + resource)
environments/dev/lxc/import-lxc.tf           new (import block + resource)
environments/dev/lxc/.terraform.lock.hcl     new (bpg/proxmox 0.114.0, windows + linux)
environments/dev/lxc/Dev-App-01.tf           terraform fmt (whitespace only)
```

Commits:
- `chore: add local .env loader`
- `docs: add task 10 cloud-init documentation`
- `feat(dev-vms): import hand-built Import-VM (20010)`
- `chore(dev-lxc): pin bpg/proxmox 0.114.0 with lock file`
- `style(dev-lxc): terraform fmt`
- `feat(dev-lxc): import hand-built Import-LXC (20020)`

---

## Useful Commands

```powershell
# Start of every session
.\load-env.ps1

# Explore state (read only)
terraform state list
terraform state show <address>
terraform state pull

# Generate config for an import block
terraform plan -generate-config-out="generated-<name>.tf"

# Lock file with checksums for PC and runner
terraform providers lock -platform=windows_amd64 -platform=linux_amd64

# Which lock files are committed
git ls-files | Select-String "terraform.lock.hcl"

# Is a file ignored, and by which rule
git check-ignore -v <path>

# Remove lines safely from a file
(Get-Content .\file.tf) | Where-Object { $_ -notmatch '<pattern>' } | Set-Content .\file.tf -Encoding UTF8
```

```bash
# Proxmox ground truth
qm config <vmid>
pct config <ctid>
```

---

## Next Task

**Task 12: Lifecycle Rules**
