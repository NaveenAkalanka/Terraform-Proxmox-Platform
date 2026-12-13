# LXC Disk Resize — Full Runbook

## Overview

This runbook documents two issues encountered when increasing `disk_size_gb` on a
running LXC container managed by Terraform. Both issues were hit in sequence during
the same operation and are documented together.

**Container affected:** `Prod-App-01` (CTID 3009), `prod-test` (CTID 405)  
**Proxmox node:** `pve-node-01`  
**Stack:** `environments/prod/lxc/`  
**Provider:** `bpg/proxmox` v0.108.0  
**Proxmox VE:** 9.1.9

---

## Issue 1 — Pipeline plan job running validate instead of plan

### Symptom

The `plan-prod-lxc` job in GitLab passed but showed no `terraform plan` output — only
`terraform validate` and `Success! The configuration is valid.` There was no diff showing
what would change on the infrastructure.

### Root Cause

A copy-paste mistake in `.gitlab-ci.yml` — the plan job scripts were copied from the
validate jobs and never updated to call `terraform plan`.

```yaml
# WRONG — what the job looked like
plan-prod-lxc:
  stage: plan
  script:
    - terraform validate    # should be terraform plan
  only:
    - prod
```

### Fix

Update every plan job in `.gitlab-ci.yml` to call `terraform plan`:

```yaml
# CORRECT
plan-prod-lxc:
  stage: plan
  script:
    - terraform plan
  only:
    - prod
```

Check all plan jobs for the same mistake — `plan-prod-vms`, `plan-staging-lxc`,
`plan-staging-vms` may all be affected if copied from the same source.

Commit and push:

```bash
git add .gitlab-ci.yml
git commit -m "fix: plan jobs running validate instead of plan"
git checkout prod
git merge main
git push origin prod
git checkout main
```

### How to verify it is fixed

The next pipeline run should show output starting with:

```
Terraform used the selected providers to generate the following execution plan.
Resource actions are indicated with the following symbols:
  ~ update in-place
```

---

## Issue 2 — Filesystem not expanded after disk resize

### Symptom

After increasing `disk_size_gb` in the module and running `terraform apply`, the Proxmox
UI correctly showed the new disk size. However, inside the container `df -h` still
reported the old size:

```
root@Prod-App-01:~# df -h
Filesystem                         Size  Used Avail Use%  Mounted on
/dev/mapper/pve-vm--3009--disk--0  7.8G  4.9G  2.5G  67%  /
```

Proxmox reported `20GB`. The container reported `7.8G`.

### What the plan showed (after Issue 1 was fixed)

```
~ resource "proxmox_virtual_environment_container" "this" {
    ~ disk {
        ~ size = 8 -> 12
      }
  }
Plan: 0 to add, 1 to change, 0 to destroy.
```

`update in-place` — safe, no destroy. Apply proceeded correctly.

### Root Cause

Proxmox resizes the LVM logical volume at the hypervisor level when Terraform applies
the change. It does **not** automatically run `resize2fs` inside the container to expand
the filesystem to match. This is expected Proxmox behaviour.

The `pct resize <id> rootfs +0M` trick that normally triggers an online filesystem
expansion returned `disk is already at specified size` because Proxmox had already
recorded the new size in its own config — it just never expanded the inner filesystem.

The filesystem also had an invalid resize inode flag, requiring a consistency check
(`e2fsck`) before `resize2fs` could run.

### Fix Procedure

> All commands run on the **Proxmox host** (`root@pve-node-01`), not inside the container.

**Step 1 — Stop the container**

```bash
pct stop 3009
```

If already stopped, output is `CT 3009 not running` — continue anyway.

**Step 2 — Run filesystem consistency check**

```bash
e2fsck -f /dev/pve/vm-3009-disk-0
```

Press `y` to allow any repairs when prompted. Expected output:

```
Resize inode not valid.  Recreate? yes
Pass 1: Checking inodes, blocks, and sizes
Pass 2: Checking directory structure
Pass 3: Checking directory connectivity
Pass 4: Checking reference counts
Pass 5: Checking group summary information
Free blocks count wrong for group #0 (22999, counted=23000). Fix? yes
Free blocks count wrong (754820, counted=754821). Fix? yes

/dev/pve/vm-3009-disk-0: ***** FILE SYSTEM WAS MODIFIED *****
```

> If the volume path does not exist, run `ls /dev/pve/` to confirm the exact name.
> Format is `vm-<CTID>-disk-<N>`.

**Step 3 — Expand the filesystem**

```bash
resize2fs /dev/pve/vm-3009-disk-0
```

Expected output:

```
Resizing the filesystem on /dev/pve/vm-3009-disk-0 to 5242880 (4k) blocks.
The filesystem on /dev/pve/vm-3009-disk-0 is now 5242880 (4k) blocks long.
```

**Step 4 — Start the container**

```bash
pct start 3009
```

**Step 5 — Verify inside the container**

```bash
df -h /
```

Expected result:

```
Filesystem                         Size  Used Avail Use%  Mounted on
/dev/mapper/pve-vm--3009--disk--0   20G  5.0G   14G  27%  /
```

---

## Adapting for Other Containers

Replace the CTID for whichever container needs the fix:

| Value | Example | Where to find it |
|-------|---------|-----------------|
| CTID | `3009` | Proxmox UI or `terraform plan` output (`id=1009`) |
| Disk path | `/dev/pve/vm-3009-disk-0` | `ls /dev/pve/` on the Proxmox host |

Full command set for any container:

```bash
pct stop <CTID>
e2fsck -f /dev/pve/vm-<CTID>-disk-0
resize2fs /dev/pve/vm-<CTID>-disk-0
pct start <CTID>
```

---

## Prevention

### For the pipeline issue

Always verify plan job logs show actual `terraform plan` output after creating new
pipeline jobs. The key indicator is the presence of a `Plan: X to add, X to change,
X to destroy.` line in the job log.

### For the disk resize issue

There is no automatic filesystem expansion built into the `bpg/proxmox` provider for
LXC containers — `reboot_after_update` only exists for VMs.

A reminder output was added to `environments/prod/lxc/` to flag this after every apply:

```hcl
output "disk_resize_notice" {
  value = "REMINDER: If disk_size_gb was changed, restart the affected container in Proxmox or run: pct restart <VMID>"
}
```

**Cleaner long-term approach** — when planning a disk resize, stop the container first:

1. Set `started = false` in the module call, push and apply
2. Change `disk_size_gb` to the new value, push and apply
3. Remove `started = false` (or set back to `true`), push and apply

The container comes back up with the expanded filesystem already active — no manual
intervention needed.
