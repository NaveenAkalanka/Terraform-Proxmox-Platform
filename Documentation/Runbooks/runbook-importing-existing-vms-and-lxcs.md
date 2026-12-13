# Runbook: Importing Existing VMs and LXCs into Terraform

Use this when a VM or LXC already exists in Proxmox (built by hand, or orphaned after state loss) and Terraform should manage it **without recreating it**.

Background and explanations: `task-11-importing-resources.md`.

---

## Golden Rules

1. **Plan locally, apply only through the pipeline.**
2. **Never apply a plan containing `-/+` (replace) or `-` (destroy)** during an import.
3. **After any edit, run `plan` again** and confirm the result.
4. **Stage files by name.** Never `git add .`
5. **Verify against Proxmox** (`qm config` / `pct config`), not just `plan`.

---

## Quick Reference

| | VM | LXC |
|---|---|---|
| Inspect on Proxmox | `qm config <id>` | `pct config <id>` |
| Resource type | `proxmox_virtual_environment_vm` | `proxmox_virtual_environment_container` |
| Import ID format | `pve-node-01/<id>` | `pve-node-01/<id>` |
| Stack | `environments/<env>/vms` | `environments/<env>/lxc` |

---

## One-Time Setup (per PC)

Skip if already done.

```powershell
# Allow local scripts (once per PC)
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

Repo root must contain:
- `.env` (gitignored) with `TF_HTTP_USERNAME`, `TF_HTTP_PASSWORD` (PAT, `api` scope), `TF_VAR_proxmox_endpoint`, `TF_VAR_proxmox_api_token`, `TF_VAR_lxc_password`
- `load-env.ps1`

Confirm `.env` is ignored:

```powershell
git check-ignore -v .env      # must print a line
```

---

## Step 1: Inspect the Resource

On the Proxmox host:

```bash
qm config <id>     # VM
pct config <id>    # LXC
```

**Save this output.** It is the baseline for Step 11.

Note anything unusual: multiple disks or NICs, odd disk sizes (e.g. `5632M`), mount points, IP settings per interface.

---

## Step 2: Decide

| Question | Guide |
|---|---|
| Module or plain resource? | Matches the module's standard build → module. Anything non-standard → plain resource block. |
| Which stack? | The environment it belongs to, `vms` or `lxc`. |
| File name? | One file per instance, e.g. `import-web-01.tf` |
| Resource name? | Lowercase with underscores, e.g. `import_web_01` |

---

## Step 3: Set Session Variables

Open a **new** PowerShell terminal and fill these in:

```powershell
$Repo  = "C:\src\pve-01"
$Stack = "environments\dev\vms"                     # or environments\dev\lxc
$Type  = "proxmox_virtual_environment_vm"           # or proxmox_virtual_environment_container
$Res   = "import_web_01"                            # Terraform resource name
$Id    = "10030"                                    # VMID / CTID
$File  = "import-web-01.tf"                         # instance file name

cd "$Repo\$Stack"
& "$Repo\load-env.ps1"
git pull
```

---

## Step 4: Check the Lock File

```powershell
git ls-files .terraform.lock.hcl
```

- **Prints the file:** fine, continue.
- **Prints nothing:** the stack has no committed lock file. Run `terraform init` first, then:

```powershell
terraform providers lock -platform=windows_amd64 -platform=linux_amd64
Select-String -Path .terraform.lock.hcl -Pattern 'version'
```

Commit it in Step 10. Pin to the newest version already used against that state. **Never downgrade a provider.**

---

## Step 5: Create the Import Block

```powershell
@"
import {
  to = $Type.$Res
  id = "pve-node-01/$Id"
}
"@ | Set-Content -Path ".\$File" -Encoding UTF8

Get-Content ".\$File"
```

The file must contain **only** the import block. Don't write a resource block, or nothing will be generated.

---

## Step 6: Initialise and Generate

```powershell
terraform init
terraform plan -generate-config-out="generated-$File"
```

- If `init` asks to **copy or migrate state**: answer **no** and stop.
- Errors after generation are normal. The file is still created.

```powershell
Get-Content ".\generated-$File"
```

---

## Step 7: Fix Until Valid

Fix errors first, then warnings. After each fix: `terraform plan` (without `-generate-config-out`).

### Known fixes

| Error / warning | Fix |
|---|---|
| `expected units to be in the range (1 - 262144), got 0` | Delete the `units = 0` line in `cpu {}` |
| `enabled` attribute is deprecated | Remove `enabled` from `network_device` |
| `attribute "enabled" is required` | Convert `network_device = [{...}]` to block syntax (below) |
| `HTTP remote state endpoint requires auth` | `.env` not loaded: `& "$Repo\load-env.ps1"` |
| `Error acquiring the state lock` | Read the **Who** line. Wait or retry. Don't force-unlock unless nothing is running. |
| `Invalid resource type` | Wrong type name. Check the Quick Reference. |

**Removing lines safely** (avoids unsaved editor changes):

```powershell
(Get-Content ".\generated-$File") |
  Where-Object { $_ -notmatch '^\s*units\s*=\s*0\s*$' } |
  Set-Content ".\generated-$File" -Encoding UTF8

Select-String -Path ".\generated-$File" -Pattern 'units'   # should print nothing
```

**Block syntax for network devices** (one block per NIC, in `net0`, `net1` order):

```hcl
  network_device {
    bridge       = "vmbr0"
    disconnected = false
    firewall     = true
    mac_address  = "BC:24:11:XX:XX:XX"
    model        = "virtio"
    mtu          = 0
    queues       = 0
    rate_limit   = 0
    trunks       = ""
    vlan_id      = 0
  }
```

---

## Step 8: Converge

```powershell
terraform plan
```

**Target:** `Plan: 1 to import, 0 to add, 0 to change, 0 to destroy`

Read every marked line:

| Symbol | Action |
|---|---|
| `+` / `~` on a setting | Decide: fix the code to match reality, or **accept** it deliberately |
| `-/+` or `# forces replacement` | **STOP.** Fix the code to match reality. Never apply. |
| `-` destroy | **STOP.** |

### Known acceptable differences

| Difference | Why | Action |
|---|---|---|
| `+ keyboard_layout = "en-us"` (VM) | `null` means provider default; VM has none set | Accept; write `"en-us"` explicitly |
| `+ timeout_*` | Terraform-side settings, never sent to Proxmox | Accept |

Other resources in the stack must show **no** changes.

---

## Step 9: Merge and Tidy

```powershell
Get-Content ".\generated-$File" |
  Where-Object { $_ -notmatch '__generated__|Please review these resources' } |
  Add-Content ".\$File"

Remove-Item ".\generated-$File"
terraform fmt
Get-Content ".\$File" -TotalCount 10
terraform plan
```

- The top of the file shows the `import {}` block, then the `resource` block.
- The plan must be **identical** to Step 8.
- If `fmt` reformatted other files, commit them separately.

Optional comment above the import block:

```hcl
# Imported from a hand-built resource. Kept on purpose: harmless once in state, re-imports if state is lost.
```

---

## Step 10: Commit, Push, Apply via Pipeline

```powershell
cd $Repo
git status --short
```

**Check:** only the expected files appear, and **no `.env`**.

```powershell
# Lock file (only if created in Step 4)
git add "$Stack\.terraform.lock.hcl"
git commit -m "chore: pin provider with lock file"

# Formatting of other files (only if fmt changed them)
git add "$Stack\<file>.tf"
git commit -m "style: terraform fmt"

# The import
git add "$Stack\$File"
git commit -m "feat: import hand-built <name> ($Id)"

git push origin main
```

In GitLab, before running **apply**:

| Check in the job log | Expected |
|---|---|
| `init` | `Reusing previous version of bpg/proxmox from the dependency lock file`, correct version, no "made some changes to the lock file" |
| `plan` | Same as the local plan from Step 9 |

If the plans differ: **stop.** Causes: unpushed or unpulled code, different variable values, drift, provider version, wrong branch.

Expected apply result:

```
Import complete [id=pve-node-01/<id>]
Apply complete! Resources: 1 imported, 0 added, X changed, 0 destroyed.
```

---

## Step 11: Verify

**Code and state** (PC):

```powershell
cd "$Repo\$Stack"
& "$Repo\load-env.ps1"
git pull
terraform plan          # must say: No changes.
```

**State and Proxmox** (Proxmox host):

```bash
qm config <id>     # or pct config <id>
```

Compare line by line with the Step 1 baseline. Only deliberately accepted changes may differ (e.g. `keyboard: en-us`).

---

## Step 12: Close Out

- [ ] Import block kept (with comment) or removed, deliberately
- [ ] Gotchas recorded (below)
- [ ] Task or change documented

---

## Gotchas Checklist

Check each one after an import and record any that apply.

| Check | Risk |
|---|---|
| Disk size not a whole GB (e.g. `5632M`) | Terraform records whole GB. Editing that disk in code could attempt a shrink, which Proxmox can't do. |
| LXC with IP config on some interfaces only | `ip_config` maps to interfaces **by position**. Code may not match reality even when `plan` is clean. Don't change networking via Terraform without checking `pct config` afterwards. |
| LXC `template_file_id = ""` | The template is unknown. Terraform **cannot recreate** this container if it's destroyed. |
| Attributes left as `null` | `null` means "provider default", not "unset". May appear as `+` in the plan. |
| Disks on non-default storage | Confirm `datastore_id` per disk matches reality. |

---

## Recovery Use: Re-importing After State Loss

If state was lost but the resources still run in Proxmox:

1. If the `import {}` blocks are still in the code: run the pipeline. The plan should show `1 to import` per resource and **nothing** to add or destroy. Apply.
2. If they were removed: re-add an import block per resource (Step 5), then follow Steps 8 to 11.
3. **Never apply after state loss without reading the plan.** A `+ create` for an existing resource means an import block is missing.
