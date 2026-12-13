# Task 04 — VM Module

## Overview

This task creates a reusable Terraform module for Virtual Machines. The module defines how a VM is built once, with sensible defaults based on the existing Proxmox setup. Any environment that needs a VM simply calls this module and only specifies what is different.

**Module Location:** `modules/vm/`  
**Provider:** `bpg/proxmox` v0.106.0  
**Setup Type:** Manual (no cloud-init)

---

## How Modules Work

```
modules/vm/          ← defines HOW a VM is built (logic lives here)
      ↓ called by
environments/dev/vms/main.tf   ← defines WHAT VMs exist (values live here)
environments/prod/vms/main.tf  ← same module, different values
```

The module contains no hardcoded values — everything is a variable. Environments pass values into the module. This means:
- VM logic is written once
- Adding a new VM = a few lines in the environment file
- Changing how all VMs are built = change the module once

---

## Files Created

```
modules/vm/
├── variables.tf   # All input variables with defaults
├── main.tf        # The actual VM resource definition
└── outputs.tf     # Values the module exposes after creation
```

---

## Default Values (Based on Existing Proxmox Setup)

These defaults were derived from inspecting existing VMs on the Proxmox host (`qm config`):

| Setting | Default | Source |
|---------|---------|--------|
| `node_name` | `pve-node-01` | Proxmox hostname |
| `cpu_cores` | `2` | Matches existing VMs |
| `memory_mb` | `2048` | Matches existing VMs |
| `disk_size_gb` | `20` | Reasonable default |
| `datastore_id` | `local-lvm` | Existing VM storage |
| `network_bridge` | `vmbr0` | Existing VM network |
| `cpu type` | `x86-64-v2-AES` | Existing VM CPU type |
| `scsi_hardware` | `virtio-scsi-single` | Existing VM controller |
| `network model` | `virtio` | Existing VM NIC type |
| `firewall` | `true` | Existing VM setting |
| `on_boot` | `true` | `onboot=1` in existing VMs |
| `agent_enabled` | `false` | Agent disabled in existing VMs |
| `os_type` | `l26` | Linux 2.6+ |
| `tags` | `["terraform"]` | Marks Terraform-managed VMs |

---

## File Contents

### `variables.tf`

Declares all inputs. Required variables have no default — they must be supplied when calling the module. Everything else has a default and is optional.

**Required variables (must always be specified):**
- `vm_name` — name of the VM
- `template_id` — VMID of the Proxmox template to clone from

**Optional variables (defaults apply if not specified):**
- All others listed in the defaults table above

### `main.tf`

```hcl
resource "proxmox_virtual_environment_vm" "this" {
  name        = var.vm_name
  node_name   = var.node_name
  vm_id       = var.vm_id
  description = var.description
  tags        = var.tags
  on_boot     = var.on_boot

  clone {
    vm_id = var.template_id
    full  = true
  }

  cpu {
    cores   = var.cpu_cores
    sockets = 1
    type    = "x86-64-v2-AES"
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

**Key settings explained:**

| Setting | Value | Why |
|---------|-------|-----|
| `clone.full = true` | Full clone | Independent copy of template — changes don't affect the template |
| `memory.floating = 0` | Disabled | Turns off memory ballooning for stability |
| `disk.iothread = true` | Enabled | Better disk performance with virtio-scsi-single |
| `disk.discard = "ignore"` | Ignore | Safe default — can be changed to `on` for SSDs with TRIM support |
| `vm_id = null` | Auto-assign | Proxmox picks the next available ID if not specified |

### `outputs.tf`

Exposes values after the VM is created. Other Terraform code can reference these.

```hcl
output "vm_id"    # The assigned VMID
output "vm_name"  # The VM name
output "node_name" # The Proxmox node it was created on
```

---

## How to Use This Module

When defining a VM in an environment, call the module and only specify what differs from defaults:

**Minimal example (uses all defaults):**
```hcl
module "my_vm" {
  source      = "../../../modules/vm"
  vm_name     = "dev-web-01"
  template_id = 8000
}
```

**Custom example (override specific defaults):**
```hcl
module "my_vm" {
  source       = "../../../modules/vm"
  vm_name      = "dev-db-01"
  template_id  = 8000
  cpu_cores    = 4
  memory_mb    = 8192
  disk_size_gb = 100
  tags         = ["terraform", "dev", "database"]
}
```

---

## Notes

- The module does not contain provider configuration — that lives in the environment stack
- Cloud-init support is not included in this version — VMs are configured manually after creation
- `agent_enabled = false` by default — set to `true` once the QEMU guest agent is installed inside the VM OS
- This module will be replicated for LXC containers in a future task with different resource types

---

## Next Task

**Task 05 — Using the VM Module (Creating Your First VM)**
