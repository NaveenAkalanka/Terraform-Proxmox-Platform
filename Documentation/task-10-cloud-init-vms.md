# Task 10 — Cloud-Init VM Support and Direct QCOW2 Deployment

## Overview

This task extends the reusable VM module to support cloud-init and direct QCOW2 cloud image deployment. The goal was to prove that one module could handle all VM deployment patterns without needing separate modules per OS or image type.

**Module Location:** `modules/vm/`  
**Provider:** `bpg/proxmox` v0.106.0  
**Proxmox Node:** pve-node-01  
**Network:** 10.20.30.0/24, Gateway: 10.20.30.1, Bridge: vmbr0

---

## Why Cloud-Init

Without cloud-init:
```
Terraform creates VM
        ↓
Manual login via Proxmox console
        ↓
Manually set hostname, user, SSH keys, network
        ↓
Finally ready
```

With cloud-init:
```
Terraform creates VM
        ↓
Cloud-init runs automatically on first boot
        ↓
VM is ready — user created, SSH key injected, network configured
```

No manual steps. Every VM is immediately reachable by Ansible after creation.

---

## Why Cloud Images Instead of Manual Templates

| Approach | Time | Steps |
|----------|------|-------|
| Manual template (Task 05) | 1-2 hours | Download ISO, install OS, clean up, convert |
| Cloud image | 5 minutes | Download image, import to Proxmox, done |

Cloud images are pre-built minimal OS images with cloud-init already installed. This is how enterprises manage templates at scale.

---

## Proxmox Storage Setup

Cloud images are stored under:

```
/var/lib/vz/import/
```

`local` storage must have the `import` content type enabled. Check in Proxmox UI under **Datacenter → Storage → local → Edit → Content**.

Images tested:

```
alpine-3.24.2-x86_64-cloudinit-r0.qcow2
debian-13-generic-amd64.qcow2
Rocky-9-GenericCloud.latest.x86_64.qcow2
Rocky-10-GenericCloud.latest.x86_64.qcow2
```

---

## QCOW2 Disk Size Rule

Always check the virtual size before setting `disk_size_gb`:

```bash
qemu-img info /var/lib/vz/import/<image>.qcow2
```

Pay attention to `virtual size` not `disk size`:

```
virtual size: 10 GiB   ← this is what matters
disk size: 616 MiB     ← compressed file size, ignore this
```

**Rule:** `disk_size_gb` must be >= QCOW2 virtual size. Proxmox cannot shrink disks.

---

## Updated VM Module

### New Variables Added to `modules/vm/variables.tf`

```hcl
variable "cpu_type" {
  type        = string
  description = "Proxmox CPU type"
  default     = "x86-64-v2-AES"
}

variable "cloud_init_enabled" {
  type        = bool
  description = "Enable Proxmox cloud-init configuration"
  default     = false
}

variable "cloud_init_user" {
  type        = string
  description = "Cloud-init username"
  default     = null
}

variable "cloud_init_password" {
  type        = string
  description = "Cloud-init password"
  default     = null
  sensitive   = true
}

variable "cloud_init_ssh_keys" {
  type        = list(string)
  description = "SSH public keys added by cloud-init"
  default     = []
}

variable "cloud_init_ipv4_address" {
  type        = string
  description = "IPv4 address in CIDR notation or dhcp"
  default     = "dhcp"
}

variable "cloud_init_ipv4_gateway" {
  type        = string
  description = "IPv4 gateway. Leave null when using DHCP"
  default     = null
}

variable "direct_image_enabled" {
  type        = bool
  description = "Create VM directly from an existing Proxmox cloud image instead of cloning a template"
  default     = false
}

variable "direct_image_id" {
  type        = string
  description = "Existing Proxmox import image ID, for example local:import/alpine.qcow2"
  default     = null
}

variable "cloud_init_upgrade" {
  type        = bool
  description = "Enable provider-managed cloud-init package upgrade on first boot"
  default     = true
}
```

### Updated `modules/vm/main.tf`

Dynamic blocks control which mode is active:

```hcl
resource "proxmox_virtual_environment_vm" "this" {
  name        = var.vm_name
  node_name   = var.node_name
  vm_id       = var.vm_id
  description = var.description
  tags        = var.tags
  on_boot     = var.on_boot

  dynamic "clone" {
    for_each = var.direct_image_enabled ? [] : [1]
    content {
      vm_id = var.template_id
      full  = true
    }
  }

  dynamic "initialization" {
    for_each = var.cloud_init_enabled ? [1] : []
    content {
      datastore_id = var.datastore_id
      upgrade      = var.cloud_init_upgrade

      ip_config {
        ipv4 {
          address = var.cloud_init_ipv4_address
          gateway = var.cloud_init_ipv4_gateway
        }
      }

      user_account {
        username = var.cloud_init_user
        password = var.cloud_init_password
        keys     = var.cloud_init_ssh_keys
      }
    }
  }

  cpu {
    cores   = var.cpu_cores
    sockets = 1
    type    = var.cpu_type
  }

  memory {
    dedicated = var.memory_mb
    floating  = 0
  }

  disk {
    datastore_id = var.datastore_id
    interface    = "scsi0"
    size         = var.disk_size_gb
    iothread     = true
    discard      = "ignore"
    import_from  = var.direct_image_enabled ? var.direct_image_id : null
  }

  network_device {
    bridge   = var.network_bridge
    model    = "virtio"
    firewall = var.firewall
  }

  operating_system {
    type = var.os_type
  }

  vga {
    type   = "std"
    memory = 16
  }

  agent {
    enabled = var.agent_enabled
  }

  scsi_hardware = "virtio-scsi-single"
}
```

---

## Supported Deployment Modes

### Mode 1 — Normal Template Clone (original behaviour, unchanged)

```hcl
module "dev_web_01" {
  source      = "../../../modules/vm"
  vm_name     = "dev-web-01"
  template_id = 20000
}
```

### Mode 2 — Template Clone with Cloud-Init

```hcl
module "dev_web_01" {
  source      = "../../../modules/vm"
  vm_name     = "dev-web-01"
  vm_id       = 111
  template_id = 20001

  cloud_init_enabled      = true
  cloud_init_upgrade      = false
  cloud_init_user         = "ops"
  cloud_init_ssh_keys     = ["ssh-ed25519 AAAA..."]
  cloud_init_ipv4_address = "10.20.30.10/24"
  cloud_init_ipv4_gateway = "10.20.30.1"
}
```

### Mode 3 — Direct QCOW2 Cloud Image (no template needed)

```hcl
module "dev_web_01" {
  source  = "../../../modules/vm"
  vm_name = "dev-web-01"
  vm_id   = 111

  direct_image_enabled = true
  direct_image_id      = "local:import/debian-13-generic-amd64.qcow2"

  cloud_init_enabled      = true
  cloud_init_upgrade      = true
  cloud_init_user         = "ops"
  cloud_init_ssh_keys     = ["ssh-ed25519 AAAA..."]
  cloud_init_ipv4_address = "10.20.30.10/24"
  cloud_init_ipv4_gateway = "10.20.30.1"
}
```

---

## Distribution-Specific Profiles

### Alpine 3.24

```hcl
cloud_init_enabled = true
cloud_init_upgrade = false      # apk upgrade fails with exit code 99
cloud_init_user    = "alpine"   # stock image hardcodes doas rules for alpine user
disk_size_gb       = 2
```

Image: `alpine-3.24.2-x86_64-cloudinit-r0.qcow2`

### Debian 13

```hcl
cloud_init_enabled = true
cloud_init_upgrade = true
cloud_init_user    = "ops"
disk_size_gb       = 4
```

Image: `debian-13-generic-amd64.qcow2`

### Rocky Linux 9

```hcl
cloud_init_enabled = true
cloud_init_upgrade = true
cloud_init_user    = "ops"
cpu_type           = "host"    # Rocky 9 needs modern CPU features
disk_size_gb       = 10        # Rocky image virtual size is 10GB
```

Image: `Rocky-9-GenericCloud.latest.x86_64.qcow2`

### Rocky Linux 10 — INCOMPATIBLE with this host

```
Rocky 10 requires x86-64-v3 CPU baseline
Current host CPU (older, low-power) only supports x86-64-v2
Result: VM boots into GRUB then immediately resets
Do not use Rocky 10 on this host
```

---

## Terraform and Ansible Integration

With cloud-init, VMs are immediately Ansible-ready after creation:

```
Terraform creates VM
        ↓
Cloud-init injects SSH public key and creates user
        ↓
Ansible connects via SSH immediately
        ↓
No manual console access needed
```

Responsibility split:

| Tool | Responsibility |
|------|---------------|
| Terraform | Create VM, set resources, cloud-init seed |
| Cloud-init | First boot — user, SSH key, hostname, network, optional packages |
| Ansible | Ongoing configuration — packages, services, app deployment |

---

## Cloud-Init Verification Commands

Run inside the VM after creation:

```bash
# Wait for cloud-init to finish
cloud-init status --wait

# Check detailed status
cloud-init status --long

# Rocky Linux requires sudo
sudo cloud-init status --wait
sudo cloud-init status --long
```

Expected final result:
```
status: done
errors: []
```

---

## Known Issues Encountered

| Issue | Cause | Fix |
|-------|-------|-----|
| `shrinking disks is not supported` | QCOW2 virtual size larger than `disk_size_gb` | Set `disk_size_gb` >= QCOW2 virtual size |
| Rocky 10 resets after GRUB | Host CPU does not meet x86-64-v3 requirement | Use Rocky 9 instead |
| Alpine doas error for custom user | Stock image hardcodes `permit nopass alpine` | Use `cloud_init_user = "alpine"` |
| Alpine package upgrade fails | `apk upgrade` returns exit code 99 | Set `cloud_init_upgrade = false` |
| Tainted resource after failed apply | VM creation failed partway through | Run `qm destroy <vmid> --purge 1` then re-apply |
| Cloud-init deprecation warning | Proxmox generates old string-form `user:` field | Warning only — not an error, still works |
| Rocky cloud-init permission error | Normal user cannot read `/run/cloud-init/cloud.cfg` | Use `sudo cloud-init status` |
| CPU type could not be overridden per VM | CPU model was previously hardcoded in module | Added `cpu_type` variable to module |

---

## Useful Commands

```bash
# Check QCOW2 virtual size before deploying
qemu-img info /var/lib/vz/import/<image>.qcow2

# Check VM pending/current config in Proxmox
qm pending <vmid>

# Destroy a partially created (tainted) VM
qm destroy <vmid> --purge 1

# Check host CPU capability level
/lib64/ld-linux-x86-64.so.2 --help | grep x86-64

# Trigger empty pipeline run without file changes
git commit --allow-empty -m "chore: trigger pipeline"
git push
```

---

## Final Validation

After all VMs are created and cloud-init completes, a clean plan confirms everything is in sync:

```
No changes. Your infrastructure matches the configuration.
```

---

## Next Task

**Task 11 — Ansible Integration**
