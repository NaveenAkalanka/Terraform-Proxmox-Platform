# Task 12: Lifecycle Rules and Deletion Protection

## Overview

This task covers the four Terraform `lifecycle` rules and Proxmox's own `protection` flag, and uses them to protect the containers that matter.

**Result:**

| Resource | Stack | Protection |
|---|---|---|
| Prod-App-01 (3009) | prod/lxc | Proxmox `protection` |
| Mgmt-Ansible-01 (3008) | mgmt/lxc | Proxmox `protection` |
| Mgmt-Jump-01 (3010) | mgmt/lxc | Proxmox `protection` |
| Import-VM (20010) | dev/vms | `prevent_destroy` + Proxmox `protection` |
| Import-LXC (20020) | dev/lxc | `prevent_destroy` + `ignore_changes = [tags]` |

Also completed during this task:
- every stack has a committed `.terraform.lock.hcl`, all pinned to bpg/proxmox **0.115.0**, with Windows and Linux checksums
- the LXC module has an optional `protection` variable (default `false`)
- leftover merge conflict markers on the `staging` branch were removed; `main`, `staging` and `prod` are identical

---

## Important Concepts

### Pets vs cattle

| | Pet | Cattle |
|---|---|---|
| What it is | A machine with important content inside it | A machine with nothing important inside it |
| If it is lost | A disaster | Rebuild it from code |
| Where its content lives | On its own disk | In Git (code, cloud-init, Ansible) and on separate storage or backups |
| In this lab | Prod-App-01, Mgmt-Jump-01, Mgmt-Ansible-01 | Throwaway test instances |

The test for any machine: **"If it vanished now, could it be rebuilt from Git in 10 minutes with nothing lost?"** Yes means cattle. No means pet: use deletion protection and backups.

Lifecycle rules are how Terraform is told which kind each machine is. Two rules protect pets; two are only safe for cattle.

### What a `lifecycle` block is

An instruction to Terraform, stored only in code. It never changes Proxmox or state, so a commit that only changes `lifecycle` produces `No changes`. It takes effect at plan time, locally or in the pipeline, without any apply.

A resource can have only **one** `lifecycle` block. All rules go inside it:

```hcl
  lifecycle {
    prevent_destroy = true
    # Tags are managed by hand in the Proxmox UI, so Terraform must not revert them.
    ignore_changes = [tags]
  }
```

Two `lifecycle` blocks in one resource fail with `Duplicate lifecycle block`.

### The four rules

| Rule | Effect | Use on | Real-world example |
|---|---|---|---|
| `prevent_destroy` | The plan **errors** if it would destroy the resource, including a `-/+` replace | Pets | A production database protected from a cleanup mistake |
| `ignore_changes` | Terraform stops comparing the listed attributes, **in both directions** | Both | Tags added by an ops team, settings managed by Ansible |
| `replace_triggered_by` | Forces a replace when a referenced resource changes, even if this resource's own config didn't | Cattle only | Web servers rebuilt automatically when the golden image changes |
| `create_before_destroy` | Replacement order becomes create, then destroy (no gap) | Cattle only | A web server replaced behind a load balancer with no downtime |

### `prevent_destroy` limits

- It protects against **plans** that destroy or replace the resource.
- It does **not** protect against the code being deleted. If the file or block is removed, the rule is removed with it, and the plan shows a normal destroy.
- It does not stop deletion from the Proxmox UI or CLI.
- It conflicts with `replace_triggered_by`: a replace is a destroy, so `prevent_destroy` wins and the plan fails.

### `ignore_changes` limits

- Changes made **in code** to an ignored attribute are also ignored, silently. A green pipeline does not mean the change happened.
- Keep the list narrow and comment why each attribute is ignored. Avoid `ignore_changes = all`.
- It affects updates only. On creation, the value in code is still used.

### Replacement order

| Symbol | Meaning |
|---|---|
| `-/+` | Destroy, then create (default). A gap exists between the two. For a real VM this is downtime. |
| `+/-` | Create, then destroy (`create_before_destroy`). Both exist at the same time for a moment. |

During `+/-`, the old instance is shown as a **deposed object**: replaced, waiting to be destroyed. If that destroy fails, the deposed object stays in state and the next apply retries it.

A replacement always produces a **new** machine (new ID, blank disks). Neither order preserves data.

### Why `create_before_destroy` rarely fits Proxmox

While both instances exist, the new one needs its own identity:

| Fixed value | Result during create-before-destroy |
|---|---|
| VMID / CTID | Create fails: the ID already exists |
| Static IP | Two machines with the same IP |
| Hostname | Duplicate names in DNS or Ansible inventory |

It only works with auto-assigned IDs and DHCP or otherwise non-clashing addresses.

### Proxmox `protection`

A real Proxmox setting (`protection: 1`), not a Terraform rule. Proxmox refuses **any** deletion: Terraform, the UI, `qm destroy`, `pct destroy`.

```
can't remove VM 20010 - protection mode enabled
```

Setting it is an in-place change (`~ protection = false -> true`); the machine keeps running.

| Mistake | `prevent_destroy` | Proxmox `protection` |
|---|---|---|
| A change forces a replace (`-/+`) | Plan fails | Apply fails, nothing deleted |
| Instance file deleted or renamed | Not protected | Apply fails, nothing deleted |
| Deleted from Proxmox UI or CLI | Not protected | Blocked |

To delete a protected resource deliberately: set `protection = false` and remove `prevent_destroy`, apply that, then remove the resource.

### Lifecycle rules and modules

- Module calls do not accept a `lifecycle` block.
- Lifecycle values inside a module cannot come from variables.
- So `prevent_destroy` in a module applies to **every** instance built from it, including disposable dev containers.

`protection` is a normal resource argument, so it **can** be a module variable and be enabled per instance. That is the approach used here.

### Provider versions and lock files

- Without a committed lock file, every `init` (local and runner) picks the newest version allowed by the constraint (`~> 0.106`). The version silently changes over time: 0.114.0 one week, 0.115.0 the next.
- `terraform init` respects the lock file. `terraform init -upgrade` ignores it and fetches the newest allowed version.
- **Upgrading a provider is safe to try; downgrading is risky**, because an older provider may not read state written by a newer one.
- A provider upgrade can change plans with no code change. After any upgrade, the plan must say `No changes` before committing.

Upgrade procedure per stack:

```powershell
terraform init -upgrade
terraform providers lock -platform=windows_amd64 -platform=linux_amd64
Select-String -Path .terraform.lock.hcl -Pattern 'version'
terraform plan      # must say: No changes
```

---

## Scenario Reference

| Scenario | What happens / correct action |
|---|---|
| `plan -destroy` on a resource with `prevent_destroy` | Full destroy plan is built, then `Error: Instance cannot be destroyed`. Nothing happens. |
| File containing a `prevent_destroy` resource is deleted | Plan shows `1 to destroy` with no error. Proxmox `protection` is what stops it. |
| `qm destroy` / `pct destroy` on a protected machine | `protection mode enabled`. Nothing deleted. |
| Tag added in the Proxmox UI, no `ignore_changes` | Plan shows the tag being removed. The next apply removes it. |
| Tag added in the UI, `ignore_changes = [tags]` | `No changes`. |
| Tags changed in code, `ignore_changes = [tags]` | `No changes`, silently. The change never reaches Proxmox. |
| Commit that only changes `lifecycle` | `No changes` in every plan. |
| Image changes, server has `replace_triggered_by = [image]` | Server shows `-/+ ... will be replaced due to changes in replace_triggered_by`. |
| `prevent_destroy` + `replace_triggered_by`, trigger fires | Plan fails: a replace is a destroy. |
| `create_before_destroy` on a container with a fixed CTID and static IP | Create fails or causes an IP clash. Don't use it there. |
| A machine has configuration done by hand inside it | It's a pet. Use `protection` (and `prevent_destroy` where possible), plus backups. Replacement of any kind loses that content. |
| Cloud-init file changes, VM has no `replace_triggered_by` | The file updates; the VM is not rebuilt; cloud-init only runs on first boot, so nothing changes inside the VM. |
| Lock file missing in a stack | `init` picks the newest allowed provider version. Commit a lock file. |
| Two stacks on different provider versions | Fine short-term. Align by upgrading, never by downgrading. |

---

## Lab: Replacement Rules Without Real VMs

`terraform_data` is a built-in resource that only stores a value in state. It behaves exactly like a real resource for plan and apply, with no provider, credentials or Proxmox involved. The lab folder lived **outside the repo**, with no backend, so state was a local file. This is the one place where a local `apply` is fine.

```hcl
# Pretend this is a cloud image
resource "terraform_data" "image" {
  input = "debian-13-v1"
}

# Pretend this is a VM built from that image
resource "terraform_data" "server" {
  input = "web-01"

  lifecycle {
    replace_triggered_by  = [terraform_data.image]
    create_before_destroy = true   # added for the second experiment
  }
}
```

| Experiment | Result |
|---|---|
| Change only the image (`v1` → `v2`) | Image: `~ update in-place`. Server: `-/+ ... replaced due to changes in replace_triggered_by`, with its own config unchanged. |
| Apply (default order) | `server: Destroying` → `image: Modifying` → `server: Creating`. New server ID. |
| Add `create_before_destroy`, change to `v3`, apply | Symbol `+/-`. `image: Modifying` → `server: Creating` → `server (deposed object ...): Destroying`. |

---

## Implementation

### LXC module: optional protection

`modules/lxc/variables.tf`:

```hcl
variable "protection" {
  type        = bool
  description = "Proxmox protection: blocks deletion of this container from any tool (Terraform, UI, CLI)"
  default     = false
}
```

`modules/lxc/main.tf`, inside `proxmox_virtual_environment_container.this`:

```hcl
  protection    = var.protection
```

With `default = false`, every existing stack planned `No changes`. Local modules are read directly, so no `terraform init` is needed after editing one.

### Per-instance opt-in

```hcl
module "Prod-App-01" {
  source = "../../../modules/lxc"
  # ...
  protection = true   # Proxmox blocks deletion
}
```

### Plain resources (Import-VM, Import-LXC)

Plain resource blocks can use `lifecycle` directly, plus `protection = true` on the VM.

### Rollout order

1. Module variable added; `dev/lxc` plan: `No changes`
2. `mgmt/lxc`: lock file, baseline plan `No changes`, then `protection = true` on both containers: `2 to change`, in place
3. All stacks upgraded to 0.115.0; every plan `No changes` apart from the intended mgmt changes
4. `Prod-App-01.tf` changed on `main`; local plan of `prod/lxc`: `1 to change`
5. `main` → `staging` → `prod`; prod pipeline plan matched the local plan; prod-lxc applied
6. Verified on Proxmox: `protection: 1`, `status: running` for every container

---

## Decisions

| Decision | Reason |
|---|---|
| Module containers use Proxmox `protection`, not `prevent_destroy` in the module | `prevent_destroy` in a module can't be per instance and would block destroying dev containers. `protection` can be per instance and also covers deleted files and the UI. |
| Plan-time destroy check for prod added to the Parking Lot | `protection` fails at apply time. A pipeline check closes that gap for every cause of destroy. |
| No `create_before_destroy` or `replace_triggered_by` on real instances | All real containers are pets with fixed IDs and static IPs. |
| `ignore_changes = [tags]` on Import-LXC only | Demonstration resource; tags edited by hand. |
| All stacks on bpg/proxmox 0.115.0 | Newest version, every plan clean, removes version drift between stacks. |
| Staging resolved to `main`'s versions | `main` matched what is deployed (10.20.30.x network); the staging-only content was stale or non-functional. |

---

## Branch Repair: Committed Conflict Markers on `staging`

### What was found

A previous `Merge branch 'main' into staging` had been committed with unresolved conflict markers:

```
<<<<<<< HEAD
  hostname = "mgmt-jump-01"
=======
  hostname = "Mgmt-Jump-01"
>>>>>>> main
```

Affected on `staging`: `mgmt/lxc/Mgmt-Jump-01.tf` (markers, old 10.20.10.x values, an unused `device_passthrough` block), `mgmt/lxc/_variables.tf` (staging-only file), and `prod/lxc/Prod-App-01.tf` (a stray `>>>>>>> main` line). These files are invalid Terraform. The staging pipeline never runs the mgmt or prod stacks, so it stayed green; promoting `staging` to `prod` would have broken the prod pipeline.

Contributing factors: the local `staging` branch had no upstream (`git pull` did nothing), and a Windows edit converted `Prod-App-01.tf` to CRLF line endings, so a 2-line change touched the whole file.

### How it was diagnosed

```powershell
git fetch origin
git diff origin/prod origin/main --stat                     # which files differ between branches
git log --oneline -5 staging                                # history of the branch
git --no-pager show origin/staging:<path>                   # a file as it exists on another branch
git --no-pager diff -w --ignore-cr-at-eol <a> <b> -- <path> # ignore whitespace and line endings
```

### How it was fixed

```powershell
git merge --abort                                           # back out of the failed merge
git branch --set-upstream-to=origin/staging staging        # link local branch to GitLab
git merge main
git checkout --theirs <conflicting files>                   # take main's version
git rm environments/mgmt/lxc/_variables.tf
git add <files>
git --no-pager grep -n -E "^(<<<<<<<|=======|>>>>>>>)" -- "*.tf"   # must print nothing
git commit -m "Merge main into staging; resolve leftover conflict markers using main's versions"
git --no-pager diff staging main --stat                     # must print nothing
git push origin staging
```

Prod was then merged with a **fast-forward** (prod had no commits of its own), and `git diff prod main --stat` was empty.

### Git notes

- `--theirs` during a merge means "the branch being merged in".
- `git commit --amend` changes the last **local** commit. Never amend a pushed commit.
- In Git's pager, `q` quits. Pressing `s` saves the output to a file named by the next keystrokes.
- A merge request link printed by `git push` means an MR already exists for that branch; it does not create or merge one.

---

## Files Changed

```
modules/lxc/variables.tf                      + protection variable
modules/lxc/main.tf                           + protection = var.protection
environments/mgmt/lxc/Mgmt-Ansible-01.tf + protection = true
environments/mgmt/lxc/Mgmt-Jump-01.tf       + protection = true
environments/prod/lxc/Prod-App-01.tf         + protection = true, comment cleaned
environments/dev/vms/import-vm.tf             + lifecycle { prevent_destroy }, protection = true
environments/dev/lxc/import-lxc.tf            + lifecycle { prevent_destroy, ignore_changes = [tags] }
environments/*/*/.terraform.lock.hcl          all stacks, bpg/proxmox 0.115.0
staging branch                                conflict markers and _variables.tf removed
```

---

## Useful Commands

```powershell
# Preview a full destroy without changing anything
terraform plan -destroy

# Upgrade the provider in a stack and record checksums for PC and runner
terraform init -upgrade
terraform providers lock -platform=windows_amd64 -platform=linux_amd64

# Compare branches before promoting
git fetch origin
git diff origin/prod origin/main --stat

# Find committed conflict markers
git --no-pager grep -n -E "^(<<<<<<<|=======|>>>>>>>)" -- "*.tf"
```

```bash
# Proxmox
qm config <vmid> | grep protection
pct config <ctid> | grep protection
pct set <ctid> --tags "lab;manual"
```

---

## Next Task

**Task 13: State Operations and Safe Refactoring**
