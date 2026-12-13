# Task 17: Terraform-Managed Cloud Images

**Status:** ✅ Done
**Scope:** `environments/mgmt/vms/_images.tf` (owner of all images), plus a temporary test VM in `environments/dev/vms`
**Goal:** Stop copying cloud images onto the Proxmox host by hand. Terraform describes and downloads them, so they can be rebuilt from Git.

---

## Summary

| Part | What happened | Result |
|---|---|---|
| Inventory | 5 hand-copied images in `/var/lib/vz/import/` (2.3 GB) | Starting point |
| Ownership | One stack owns all images: `mgmt/vms` | Other stacks use them by file name |
| Alpine pilot | Import tried first, would have replaced the file. Switched to a clean takeover (`overwrite_unmanaged = true`). | Same file re-downloaded, now fully tracked |
| Test VM | `Image-Test` (8812) built in **dev** with `direct_image_id` = the managed Alpine file | Cloud-init and SSH worked, then removed |
| Remaining images | Debian 13, Ubuntu Noble, Rocky 9.8, Rocky 10.2 added as **pinned versions**, two per apply | All downloaded by Proxmox |
| Cleanup | 4 old hand-copied files deleted with `pvesm free` | Exactly 5 files, matching the `images` output |
| Tidy-up | Alpine aligned with the others, how-to guide added at the top of `_images.tf` | `0 added, 1 changed` (settings only) |

**Done when:**
- [x] Images are created and tracked by Terraform (5)
- [x] A VM is built from a Terraform-managed image
- [x] No manual download step remains

---

## Important Concepts

### The image as a resource

```hcl
resource "proxmox_download_file" "debian_13_20261026" {
  content_type   = "import"   # lands in /var/lib/vz/import/ (local:import/...)
  datastore_id   = "local"
  node_name      = "pve-node-01"
  url            = "https://cloud.debian.org/images/cloud/trixie/20261026-2643/debian-13-generic-amd64-20261026-2643.qcow2"
  overwrite      = false
  upload_timeout = 3600
}
```

Analogy: instead of going to the shop and carrying the groceries home yourself, you write a **shopping list** (code) and a **delivery service** (Proxmox) fetches the items and puts them in the cupboard. The list is the record. Crossing an item off the list removes it from the cupboard.

The old name, `proxmox_virtual_environment_download_file`, is deprecated in favour of `proxmox_download_file` (the old one goes away in provider v1.0). Provider 0.115.0 accepts the new name, and this repo uses it.

### Who downloads

Terraform, on the runner or the PC, only tells Proxmox "fetch this URL". **The Proxmox host downloads the file.** So:
- the host needs internet access (`curl -sI <url>` on the host)
- the runner never carries the data; the job just waits
- speed depends on the host's connection and the mirror

### One owner, everyone else uses by name

Shared things must have **exactly one owner** (one state). If the images lived in a module, every stack calling it would try to own the same file: clashes, and one stack's cleanup could delete a file other stacks need.

Analogy: the office kitchen's coffee order sits with facilities, not in every team's folder.

| Who | How |
|---|---|
| `mgmt/vms/_images.tf` | Owns, downloads, deletes |
| Any other stack | `direct_image_id = "local:import/<file name>"` |

A stack can't reference another stack's resources (`proxmox_download_file.x.id` only works inside `mgmt/vms`: different rooms). The file name is stable, and the `images` output lists them. (`terraform_remote_state` could read that output automatically. Not set up.)

### Why import didn't work here

The plan after an `import {}` block showed `-/+ must be replaced`:

| Line | Reason |
|---|---|
| `url ... # forces replacement` | Proxmox stores the file, not where it came from. An imported record has no URL, so the URL in code looks like a different source. |
| `size ... # forces replacement` | The import recorded size 0, so the size check saw a change (`Previous size: 0 saved in state`) |

Analogy: the jar is the right size, but there's no receipt showing which shop it came from, so the housekeeper buys a new one.

Options at that point:

| Option | Result |
|---|---|
| Force the import (`ignore_changes = [url, size]`, `overwrite = false`) | Adopted, but Terraform is permanently blind to URL and size |
| **Clean takeover** (chosen) | Remove the import block, add `overwrite_unmanaged = true` for the first apply. Proxmox deletes the hand-copied file and downloads the identical one. The record is complete. |

Adopt when replacing **would hurt** (a running VM with data). Here nothing used the file, and a re-download of the identical file cost seconds.

Before the takeover, the size was checked on the host: the URL's `content-length` (`175636480`) matched the file exactly.

### Pinned versions vs "latest" links

| Link | Behaviour with Terraform |
|---|---|
| "latest" / "current" (`.../latest/...`, `...GenericCloud.latest...`) | The file behind the link changes. With `overwrite = true`, a plan one day shows "replace" with no code change. |
| **Pinned** (dated or versioned) | Changes only when the code changes. Repeatable builds. |

Decision: **pinned** for all images.

For pinned files, `overwrite = false`:
- the file never changes, so a size re-check adds nothing
- dated links **disappear** over time (Ubuntu prunes old dated folders, Rocky moves old minors to its vault). With re-checks on, plans could start failing when a link vanishes.

Trade-off: with `overwrite = false`, Terraform no longer notices if the file is changed on disk outside Terraform.

### Versions in names, new block per version

Resource names include the version (`alpine_3_24_2`, `rocky_9_8`).

| Upgrading Alpine to 3.24.3 by... | Result |
|---|---|
| Changing the URL in `alpine_3_24_2` | The URL forces replacement: 3.24.2 is **deleted**, anything still using its name breaks, and the name lies |
| **Adding `alpine_3_24_3`** | Both exist. VMs switch deliberately. Remove the old block when nothing uses it. |

Existing VMs don't depend on the image file at all: `import_from` **copies** the image into the VM's own disk (`scsi0: local-lvm:vm-8812-disk-0`).

### Speed, timeouts, and job limits

| Observation | Consequence |
|---|---|
| Alpine (168 MB) took 5m39s; Rocky 9 (616 MB) 14m12s | Mirrors and connection vary |
| Default `upload_timeout` = 600 s | Too short for big images: set `3600` |
| Downloads in one apply run **in parallel** and share bandwidth | Add at most two images per apply |
| GitLab kills jobs after 60 minutes (default) | A killed apply can leave a **stale state lock**. Never cancel a running apply. |

### File dates after download

The re-downloaded Alpine file showed **2026-09-19** (the date on Alpine's server), not today, and not 2026-09-23 (the hand download). Proxmox keeps the server's last-modified date. A changed date still proves the file was replaced.

---

## Scenario Reference

| Scenario | What happens / correct action |
|---|---|
| Add a new image | Pinned link, new resource block with the version in its name, `overwrite = false`, `upload_timeout = 3600`, add to the output. Max two per apply. |
| New version of an existing image | New block. Switch VMs over. Delete the old block when unused. |
| Link ends in `.img` | `file_name = "<name>.qcow2"`. Import needs `.qcow2`. |
| Same-named hand-copied file already on Proxmox | `overwrite_unmanaged = true` for the first apply. `import {}` causes a replacement plan anyway. |
| Plan shows `-/+` on an image | Don't apply until you know why. Replacement deletes and re-downloads. |
| Remove an image block | **Deletes the file.** First check no code uses it: `Select-String` for the file name (note: case-insensitive). |
| Use an image from dev/staging/prod | `direct_image_id = "local:import/<file name>"` (copy from the `images` output) |
| A pinned link stops working | Existing files and plans are fine (`overwrite = false`). Re-downloading it later (rebuild) needs a new URL (archive/vault). |
| Download job runs a long time | Normal for big images. Don't cancel. |
| `Error acquiring the state lock` after a killed job | Stale lock: check owner and running jobs, then `force-unlock` (Task 14) |

---

## Implementation

### Inventory (Proxmox host)

```bash
ls -lh /var/lib/vz/import/
pvesm list local --content import
curl -sI https://dl-cdn.alpinelinux.org/alpine/ | head -1      # HTTP/2 200
```

Before: `alpine-3.24.2-x86_64-cloudinit-r0.qcow2`, `debian-13-generic-amd64.qcow2`, `Rocky-9-GenericCloud.latest.x86_64.qcow2`, `Rocky-10-GenericCloud.latest.x86_64.qcow2`, `Ubuntu-noble-server-cloudimg-amd64.qcow2`.

### Finding pinned versions (Proxmox host)

```bash
curl -s https://cloud.debian.org/images/cloud/trixie/ | grep -oE '[0-9]{8}-[0-9]+' | sort -u | tail -3
curl -s https://dl.rockylinux.org/pub/rocky/9/images/x86_64/ | grep -oE 'Rocky-9-GenericCloud-Base-[0-9.]+-[0-9.]+\.x86_64\.qcow2' | sort -u | tail -3
curl -s https://dl.rockylinux.org/pub/rocky/10/images/x86_64/ | grep -oE 'Rocky-10-GenericCloud-Base-[0-9.]+-[0-9.]+\.x86_64\.qcow2' | sort -u | tail -3
curl -s https://cloud-images.ubuntu.com/noble/ | grep -oE '20[0-9]{6}(\.[0-9]+)?' | sort -u | tail -3
```

Alpine's pattern (from alpinelinux.org/cloud): `https://dl-cdn.alpinelinux.org/alpine/v<major.minor>/releases/cloud/alpine-<version>-x86_64-cloudinit-r0.qcow2`.

### Managed images

| Resource | File | Size |
|---|---|---|
| `alpine_3_24_2` | `alpine-3.24.2-x86_64-cloudinit-r0.qcow2` | 175636480 |
| `debian_13_20261026` | `debian-13-generic-amd64-20261026-2643.qcow2` | 438894592 |
| `ubuntu_noble_20261017` | `ubuntu-noble-server-cloudimg-amd64-20261017.qcow2` | 621284352 |
| `rocky_9_8` | `Rocky-9-GenericCloud-Base-9.8-20260525.0.x86_64.qcow2` | 645988352 |
| `rocky_10_2` | `Rocky-10-GenericCloud-Base-10.2-20260525.0.x86_64.qcow2` | 544997376 |

The old Rocky "latest" files had exactly the same sizes as 9.8 and 10.2: they were the same images under unpinned names.

### Applies (mgmt-vms)

| Commit | Plan | Notes |
|---|---|---|
| Alpine takeover | `1 to add` | 5m39s |
| Debian + Ubuntu | `2 to add` | |
| Rocky 9.8 + 10.2 | `2 to add` | Rocky 9: 14m12s |
| Alpine tidy-up + guide | `0 to add, 1 to change` | settings only, 0s |

### Test VM (dev, removed)

```hcl
module "image-test" {
  source = "../../../modules/vm"

  vm_name = "Image-Test"
  vm_id   = 8812

  direct_image_enabled = true
  direct_image_id      = "local:import/alpine-3.24.2-x86_64-cloudinit-r0.qcow2"

  cpu_cores    = 1
  memory_mb    = 512
  disk_size_gb = 2
  on_boot      = false

  cloud_init_enabled      = true
  cloud_init_upgrade      = false
  cloud_init_user         = "alpine"
  cloud_init_ssh_keys     = ["ssh-ed25519 AAAA... ops@example.internal"]
  cloud_init_ipv4_address = "10.20.30.126/24"
  cloud_init_ipv4_gateway = "10.20.30.1"

  tags        = ["dev", "test"]
  description = "Task 17 test: built from Terraform-managed image"
}
```

Result: `qm config 8812` shows `scsi0: local-lvm:vm-8812-disk-0 ... size=2G`, `ipconfig0: gw=10.20.30.1,ip=10.20.30.126/24`. SSH returned `Image-Test` and `3.24.2`. Removed with `1 destroyed`, then `ssh-keygen -R 10.20.30.126`.

### Removing the old files (one-time, by hand)

```powershell
Select-String -Path modules\*\*.tf, environments\*\*\*.tf, Documentation\Templates\*.tf `
  -Pattern 'debian-13-generic-amd64\.qcow2|GenericCloud\.latest|Ubuntu-noble-server'
```

The only match was the new `ubuntu-noble-...-20261017` file, matched because `Select-String` is case-insensitive.

```bash
pvesm free local:import/debian-13-generic-amd64.qcow2
pvesm free local:import/Rocky-10-GenericCloud.latest.x86_64.qcow2
pvesm free local:import/Rocky-9-GenericCloud.latest.x86_64.qcow2
pvesm free local:import/Ubuntu-noble-server-cloudimg-amd64.qcow2
```

### Final `_images.tf`

The top of the file holds the "how to add an image" guide (pin, version in the name, `overwrite = false`, timeout, `.img` rename, output, two per apply, `overwrite_unmanaged` for takeovers). All five resources use `overwrite = false` and `upload_timeout = 3600`. The `images` output lists all five file IDs.

No template file was created for images: they live in exactly one file, so `_images.tf` itself is the template.

---

## Mistakes and Lessons

| What | Lesson |
|---|---|
| Expected `import {}` to adopt the files cleanly | Downloaded files can't carry their source URL. Check the first plan before relying on import for a new resource type. |
| Tried putting images in a module "so it works for any stack" | Shared things need one owner. Modules give every caller its own copy. |
| Predicted the file date would become "today" | Proxmox keeps the server's date. Any changed date proves the replacement. |
| Sent the plan job output as if it were the apply | A passing plan job changes nothing. The apply job waits for a click. |
| The decision questions were too much at once | One question at a time, with a suggested answer |
