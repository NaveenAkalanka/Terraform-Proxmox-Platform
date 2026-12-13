# Task 26: Disaster Recovery Rebuild

**Status:** ✅ Done
**Scope:** dev environment (Dev-App-01, Import-VM), `mgmt/vms` (`_backups.tf`, `_lxc_templates.tf`, `_pools.tf`)
**Goal:** Prove that dev can be rebuilt from Git, the pipeline and backups, and find where that claim breaks.

> Sanitized showcase copy: backup locations, schedules, retention, restore commands and recovery procedures are intentionally left out.

---

## Summary

| Part | Result |
|---|---|
| Inventory | dev = **Dev-App-01** (built by the LXC module) + **Import-VM** (built by hand in Task 11, imported) |
| Backup jobs | **as code**: one `proxmox_backup_job` per pool (`mgmt/vms/_backups.tf`). The backup storage itself is configured on the host, not in code. |
| Restore test | A backup restored to a spare ID without network, booted, checked, deleted |
| Pre-flight | 2 hidden dependencies found and fixed: the Ubuntu LXC template (→ code) and the hand-built Alpine VM template (→ pool `mgmt`, so it is backed up) |
| Drill A: machines lost | both deleted by hand; Dev-App-01 rebuilt from code, Import-VM restored from backup; drift check green again |
| Drill B: state lost | recovery from an older state copy worked; recovery by `import` alone did not (Finding B) |

---

## Important Concepts

### Terraform rebuilds configuration, not data

| Terraform brings back | Only a backup brings back |
|---|---|
| ID, CPU, RAM, disk **size**, network, firewall, pool, tags | what's **on** the disk: OS state, installed software, files |

Analogy: the architect's blueprint rebuilds the walls exactly. The furniture comes back only from the storage unit.

### "In Terraform" is not "rebuildable from Terraform"

| Machine | Built by | After loss |
|---|---|---|
| Dev-App-01 | the LXC module, from a template | the pipeline recreates it (fresh OS) |
| Import-VM | hand, then imported (Task 11) | the code only describes its **settings**. The plan would create a VM with **empty, unbootable disks**. Only the backup has its disk. |

The plan for Import-VM looked complete and harmless. That's the trap: **don't apply a plan that "creates" a hand-built machine.** Restore it, then let Terraform reconcile.

### Backups: storage by hand, policy as code

| Part | How | Why |
|---|---|---|
| Backup storage (server, share, login) | Proxmox UI, once | its password would otherwise sit in the Terraform state in plain text |
| Backup jobs | `proxmox_backup_job` | no secrets; reviewed and rebuildable like any code |

One job per **pool**: a machine is backed up because its environment tag put it in a pool (Task 19). A new dev container is covered without touching `_backups.tf`. No default schedule on purpose: a new pool without a backup time fails the plan.

**A backup you've never restored is a backup you only hope works.** It was proven before anything was deleted.

**A backup on the same disk isn't disaster recovery:** it dies with the host.

### Pre-flight: trace what the rebuild reaches for

Each dependency must be **(a) code**, **(b) in a backup**, or **(c) a written manual step**. Two were none of these:

| Dependency | Before | After |
|---|---|---|
| Ubuntu LXC template | downloaded by hand | `proxmox_download_file`, `content_type = "vztmpl"`, checksum pinned (taken over with `overwrite_unmanaged` for the first apply only, then removed) |
| Alpine VM template (`dev/vms/_lookups.tf`) | built by hand, in no pool, so in no backup | `proxmox_pool_membership` into `mgmt`: the `backup-mgmt` job covers it |

Without the second fix, a new host couldn't even **plan** `dev/vms`: the lookup's postcondition fails with "found 0".

### Finding A: a green plan isn't proof

After an out-of-band delete and rebuild, one firewall setting on the rebuilt container did not match the code, while every plan said `No changes`. The resource survived in the **state**, and the refresh didn't notice the real object was gone. Lesson: **after a rebuild, check the host, not just the plan.** Pipelines report what Terraform believes.

### Three levels of state recovery

| Level | When | Result |
|---|---|---|
| 1. GitLab's state versions | a bad apply, a damaged state | the exact earlier state (Task 13) |
| 2. An off-GitLab state copy | GitLab unreachable, state deleted | `No changes`, even from a copy **older than the rebuild** |
| 3. `import` from reality | no copy at all | **dangerous for module containers** (Finding B) |

**Why an old copy still works (level 2):** a state only has to say **which** objects Terraform owns; every plan re-reads their current settings. Proxmox IDs are chosen by you, so an old copy still points at the right objects. In clouds with random IDs, a rebuilt machine has a new ID and an old copy would point at nothing.

**Pushing an old copy back:** `terraform state push` refuses a state whose `serial` is lower than the current one. That's a safety check; override with `-force` only when you're sure the current one is the broken one.

### Finding B: an import can't recover creation-time settings

Importing Dev-App-01 into an empty state planned **`must be replaced`**, because of settings Proxmox uses once, at creation, and can't report afterwards (the root password and the template file). A state remembers them because Terraform wrote them there. An import starts empty, so the provider wants to "fix" them by rebuilding. Applying would **wipe the machine you were adopting**.

So levels 1-2 aren't just convenient: they carry information that reality can't give back.

---

## Implementation

### `mgmt/vms/_backups.tf`

One `proxmox_backup_job` per pool, driven by `for_each` over the pools, with a per-pool schedule in a local map and retention in `prune_backups`. See the file.

### `mgmt/vms/_lxc_templates.tf`

```hcl
resource "proxmox_download_file" "lxc_ubuntu_24_04_2" {
  content_type       = "vztmpl"
  datastore_id       = "local"
  node_name          = "pve-node-01"
  url                = "https://download.proxmox.com/images/system/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  file_name          = "ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  checksum           = "75a827c4ea4b2bef42e0521f51ed869e398f56b0e6b131c3cd5d284a2e0e08b5"
  checksum_algorithm = "sha256"
  overwrite          = false
  upload_timeout     = 1800
}
```

### `mgmt/vms/_pools.tf` (added)

```hcl
resource "proxmox_pool_membership" "alpine_template" {
  pool_id = proxmox_virtual_environment_pool.env["mgmt"].pool_id
  vm_id   = 20001
}
```

The drills changed no code: they were recovered entirely with existing code, backups and state operations.

---

## Mistakes and Lessons

| What happened | Lesson |
|---|---|
| `pct list \| grep ' <id> '` printed nothing, even while the container ran | `pct list` puts the ID at the start of the line. An empty `grep` "proved" a deletion it couldn't see. Use `pct status <id>` / `qm status <id>`. |
| The first backup job apply was refused | A role built for creating machines can't necessarily back them up. The error names the missing privilege exactly. |
| The Import-VM rebuild plan looked complete | A plan that **creates** a hand-built machine creates an empty one. Restore first. |
| Restore options | Restore disks to their original storages, or Terraform sees different disks and wants to replace them. Leave pool membership to Terraform. |
| A setting was wrong after a rebuild, but the plan said `No changes` | Check the host after a rebuild. |
