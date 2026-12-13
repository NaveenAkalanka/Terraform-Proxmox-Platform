# Task 13: State Operations and Safe Refactoring

**Status:** ✅ Done
**Stack used:** `environments/dev/lxc` (state `dev-lxc`)
**Goal:** Change how Terraform tracks resources (rename, stop managing, restore an old state) without destroying or recreating anything in Proxmox.

---

## Summary

| What | How | Result |
|---|---|---|
| Rename `module.Dev-App-01` to `module.dev-app-01` | `moved {}` block | Plan showed "has moved to", `0 / 0 / 0`. Container 118 untouched. |
| Stop managing Import-LXC (20020) | `removed {}` block with `destroy = false` | State lost `import_lxc`, the container kept running. |
| Restore an old state version | Downloaded version 31 from GitLab, bumped the serial, `terraform state push` | State got `import_lxc` back. Reconciled by running the pipeline again. |

**Done when:**
- [x] A rename produces a plan showing a move, not a destroy + create
- [x] A resource has been removed from state while it still runs in Proxmox
- [x] You know how to restore a previous state version in GitLab (practised end to end)

---

## Important Concepts

### The mental model

| Thing | Analogy | Where it lives |
|---|---|---|
| Code (Git) | Blueprint | GitLab repo |
| State | Logbook: "blueprint line X = real object Y" | GitLab Terraform state (only one copy) |
| Proxmox | The building | Proxmox host |
| PC / runner | Replaceable contractor | Anywhere |

Terraform decides what to do by comparing all three. State operations change **only the logbook**. They never touch Proxmox by themselves.

### Addresses are identity

Terraform knows each resource by its **address**, not by its VMID or name in Proxmox:

```
module.dev-app-01.proxmox_virtual_environment_container.this
proxmox_virtual_environment_container.import_lxc
```

Change the address in code (rename a module, rename a resource, move a resource into a module) and Terraform sees:
- the old address: in state, gone from code → **destroy**
- the new address: in code, not in state → **create**

The same container would be destroyed and recreated. A `moved` block prevents that.

### `moved` block

Tells Terraform "the object at the old address is now at the new address. Rewrite the logbook, touch nothing."

```hcl
moved {
  from = module.Dev-App-01
  to   = module.dev-app-01
}
```

- The `to` address must **exactly** match the code. It's case and character sensitive: `Dev-App-01`, `dev-App-01`, `dev-app-01` and `dev_server` are four different addresses.
- If it doesn't match, the plan shows destroy + create again. That's your signal that there's a typo.
- Plan symbol: `# module.Dev-App-01... has moved to module.dev-app-01...` with `0 to add, 0 to change, 0 to destroy`.
- It works for a whole module (every resource inside moves) or for a single resource.

### `removed` block

Tells Terraform "stop tracking this object. With `destroy = false`, leave the real object alone."

```hcl
removed {
  from = proxmox_virtual_environment_container.import_lxc

  lifecycle {
    destroy = false
  }
}
```

- The resource block itself must be **deleted** from code. The `removed` block replaces it.
- Plan symbol: `.` with "will no longer be managed by Terraform, but will not be destroyed".
- The apply prints `0 added, 0 changed, 0 destroyed`. A forget isn't counted as any of those, but state still changes.
- To manage the object again later, import it (Task 11 runbook).

### Code blocks vs CLI commands

| Goal | Code block (preferred) | CLI command |
|---|---|---|
| Rename / move | `moved {}` | `terraform state mv <from> <to>` |
| Forget | `removed {}` | `terraform state rm <address>` |
| Recreate one object | none | `terraform apply -replace=<address>` |

**Why blocks win here:** they're committed, reviewed, shown in the plan, and applied through the pipeline, and staging and prod get the same change when the code is promoted. CLI commands change shared state from one PC immediately, without a plan, and the other environments never hear about them.

### Serial and lineage

Every state file carries two identifiers:

| Field | Analogy | Meaning |
|---|---|---|
| `lineage` | Logbook cover ID | Which logbook this is. Set once when the state is created and never changes. |
| `serial` | Page number | Goes up by one every time state is written. |

Terraform refuses a `state push` when:
- the **lineage** differs (it's a different logbook), or
- the **serial** is not higher than the current one (that would overwrite newer pages).

`-force` skips both checks. Don't use it. Bump the serial instead (see the restore procedure).

Read the current serial:

```powershell
(terraform state pull | ConvertFrom-Json).serial
```

### State versions in GitLab

GitLab keeps every written state as a numbered version (the serial):

```
https://gitlab.com/api/v4/projects/40518273/terraform/state/<name>/versions/<serial>
```

Old versions are your undo history for the logbook. They're **not** backups of VM data.

### What a restore does and doesn't do

A restore puts an **old logbook** back. Proxmox and the code stay as they are. The next plan shows the gap between the restored state and the **current code**, and the next apply closes it.

In this task: after restoring version 31, the plan wanted to forget `import_lxc` again, because the code still had the `removed` block. A restore is only "permanent" if the code matches it.

### State files contain secrets

`terraform state pull` output and downloaded versions include passwords in **plain text** (for example the LXC password). Treat every state file like a password:
- Never commit it, paste it into chats, or leave it in Downloads or Temp.
- Delete local copies as soon as the operation is finished.

---

## Scenario Reference

| Scenario | What happens / correct action |
|---|---|
| Renamed a module and the plan shows destroy + create | Add a `moved {}` block. If one exists, check for a typo in `from` or `to`. |
| `moved` plan shows "has moved to" and `0/0/0` | Correct. Apply through the pipeline. |
| Want Terraform to stop managing something but keep it running | Delete the resource block, add `removed { ... destroy = false }`. |
| Deleted a resource block **without** a `removed` block | The plan shows **destroy**. Don't apply. Add the `removed` block. |
| `removed` without `destroy = false` | The object is destroyed. Always write the lifecycle block. |
| Apply says `0 added, 0 changed, 0 destroyed` after a forget | Normal. Check with `terraform state list`. |
| State got corrupted or a bad apply wrote wrong state | Restore a previous version (procedure below). Then plan and read the gap. |
| `state push` fails on serial | Bump the serial to current + 1. Don't use `-force`. |
| `state push` fails on lineage | You have a file from a different state. Stop and check which state you downloaded. |
| Restored state, plan wants to undo it | The code still describes the newer situation. Change the code, or accept that the pipeline will reapply it. |
| `prevent_destroy` on a resource you're renaming | Doesn't help. The rule is in the block you renamed, so the old address has no protection. Use `moved`. |
| Want to delete the `moved` / `removed` blocks later | Only once **every** environment that had the old address has applied them. Keeping them costs nothing. |
| Download from the API fails with 401 or an empty serial | `.env` not loaded, or you're not in the stack folder. |

---

## Implementation

### 1. Rename: `module.Dev-App-01` to `module.dev-app-01`

`environments/dev/lxc/Dev-App-01.tf`:

```hcl
module "dev-app-01" {
  # ... unchanged arguments ...
}

moved {
  from = module.Dev-App-01
  to   = module.dev-app-01
}
```

The first attempts had typos (`dev-App-01`, then `dev_server` vs `dev-app-01`), and the plan showed destroy + create each time. Once the names matched exactly:

```
# module.Dev-App-01.proxmox_virtual_environment_container.this has moved to
# module.dev-app-01.proxmox_virtual_environment_container.this
Plan: 0 to add, 0 to change, 0 to destroy.
```

Applied through the pipeline (commit "refactor(dev-lxc): rename module Dev-App-01...").

### 2. Remove from state: Import-LXC (20020)

`environments/dev/lxc/import-lxc.tf` now contains only:

```hcl
# Import-LXC (20020) was handed back to manual management (Task 13).
# destroy = false: forget it from state, keep the container running in Proxmox.
removed {
  from = proxmox_virtual_environment_container.import_lxc

  lifecycle {
    destroy = false
  }
}
```

The `import {}` block and the resource block were deleted. Applied through the pipeline (commit "refactor(dev-lxc): stop managing Import-LXC").

Verification:

```powershell
terraform state list      # only module.dev-app-01...this
terraform plan            # No changes.
```

```bash
pct status 20020          # status: running
```

### 3. Restore rehearsal

| Serial | Event |
|---|---|
| 31 | Before the removal (contains `import_lxc`) |
| 32 | After the `removed` apply |
| 34 | Restored version 31 with `state push` (prepared as 33, Terraform saved it as 34) |
| 35 | Pipeline apply forgot `import_lxc` again |

The jump from 33 to 34 was unexpected. The most likely explanation is that Terraform bumps the serial when it writes state whose content differs from its last snapshot. What matters is that every write moves the serial up, so serials only ever go up.

---

## Procedure: Restore a Previous State Version

Last resort. Use it only when the current state is wrong, and read every plan afterwards.

Run from the stack folder with `.env` loaded. Example: `dev-lxc`, restoring version 31.

**1. Make sure nothing is running.** No pipeline jobs on this stack.

**2. Back up the current state:**

```powershell
terraform state pull | Set-Content "$env:TEMP\dev-lxc-current-backup.json" -Encoding UTF8
(terraform state pull | ConvertFrom-Json).serial      # note it, e.g. 32
```

**3. Download the old version:**

```powershell
$State = "dev-lxc"
$Ver   = 31
Invoke-WebRequest `
  -Uri "https://gitlab.com/api/v4/projects/40518273/terraform/state/$State/versions/$Ver" `
  -Headers @{ "PRIVATE-TOKEN" = $env:TF_HTTP_PASSWORD } `
  -OutFile "$env:TEMP\$State-v$Ver.json"
```

**4. Check the lineage matches and look at what's inside:**

```powershell
$old = Get-Content "$env:TEMP\$State-v$Ver.json" -Raw | ConvertFrom-Json
$cur = terraform state pull | ConvertFrom-Json
$old.lineage -eq $cur.lineage        # must be True
$old.serial; $cur.serial
$old.resources | ForEach-Object { "$($_.module) $($_.type).$($_.name)" }
```

**5. Bump the serial to current + 1:**

```powershell
$old.serial = $cur.serial + 1
$old | ConvertTo-Json -Depth 100 | Set-Content "$env:TEMP\$State-restore.json" -Encoding UTF8
```

`-Depth 100` is required. The default depth (2) silently cuts off nested data and produces a broken state file.

**6. Push:**

```powershell
terraform state push "$env:TEMP\$State-restore.json"
```

No `-force`. If it's refused, read the error. Don't override it.

**7. Verify and read the plan:**

```powershell
terraform state list
terraform plan
```

The plan shows the gap between the restored state and the current code. Decide whether the code or the restored state is right before anything is applied through the pipeline.

**8. Delete every local state file:**

```powershell
Remove-Item "$env:TEMP\$State-*.json", "$env:TEMP\dev-lxc-current-backup.json"
Get-ChildItem "$env:TEMP\*.json" | Where-Object Name -like "$State*"    # must print nothing
```

---

## Command Reference

| Command | Effect | Writes state? |
|---|---|---|
| `terraform state list` | Lists every address in state | No |
| `terraform state show <address>` | Shows the recorded attributes of one object | No |
| `terraform state pull` | Prints the whole state as JSON (contains secrets) | No |
| `terraform state push <file>` | Replaces the remote state | **Yes** |
| `terraform state mv <from> <to>` | Renames an address immediately | **Yes** |
| `terraform state rm <address>` | Forgets an object immediately | **Yes** |
| `terraform apply -replace=<address>` | Destroys and recreates one object | **Yes** + Proxmox |

The last four bypass the pipeline. Prefer `moved` / `removed` blocks and pipeline applies.

---

## Lessons

- A rename is a destroy + create unless you tell Terraform otherwise. Read every plan after renaming anything.
- Typos in `moved` don't error. They just produce a destroy plan. The plan is the test.
- `prevent_destroy` doesn't protect against renames, because the rule moves with the block.
- A restore without changing the code is temporary. The next pipeline run reapplies whatever the code says.
- Downloaded state files are secrets. Clean them up as part of the procedure, not afterwards.
- When a result doesn't match the prediction, check the facts first. In this task, the "missing" apply simply had never run, and the pipeline list proved it.
