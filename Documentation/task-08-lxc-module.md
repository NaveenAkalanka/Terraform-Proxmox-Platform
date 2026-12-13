# Task 08 — LXC Module

## Overview

This task creates a reusable Terraform module for LXC containers and sets up the `environments/dev/lxc/` stack. LXC containers are lighter than VMs and don't require a base template to be manually created — they use pre-built container templates downloaded from the Proxmox repository.

**Module Location:** `modules/lxc/`  
**Provider:** `bpg/proxmox` v0.106.0  
**Default Template:** `local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst`

---

## How LXC Differs from VMs

| | VMs | LXC Containers |
|--|-----|----------------|
| Template | Manually built, converted | Downloaded from Proxmox repo |
| Isolation | Full kernel isolation | Shares host kernel |
| Resource usage | Heavier | Lighter |
| Boot time | Slower | Fast |
| Use case | Full OS, Windows, custom kernels | General servers, Docker, services |

---

## Files Created

```
modules/lxc/
├── versions.tf    # Provider version declaration
├── variables.tf   # All input variables with defaults
├── main.tf        # The actual container resource definition
└── outputs.tf     # Values the module exposes after creation

environments/dev/lxc/
├── versions.tf        # Provider version
├── provider.tf        # Provider configuration
├── backend.tf         # GitLab state backend
└── dev-nginx-01.tf    # First LXC container
```

---

## Default Values

| Setting | Default | Notes |
|---------|---------|-------|
| `node_name` | `pve-node-01` | Proxmox hostname |
| `template_file_id` | `ubuntu-24.04-standard` | Ubuntu 24.04 LXC template |
| `cpu_cores` | `1` | Sufficient for most containers |
| `memory_mb` | `512` | Lightweight default |
| `swap_mb` | `512` | Matches memory |
| `disk_size_gb` | `8` | Minimal footprint |
| `datastore_id` | `local-lvm` | Existing storage |
| `network_bridge` | `vmbr0` | Existing network |
| `ip_address` | `dhcp` | DHCP by default |
| `on_boot` | `true` | Start on host boot |
| `unprivileged` | `true` | Safer default |
| `nesting` | `false` | Enable for Docker inside LXC |
| `firewall` | `true` | Network firewall enabled |
| `os_type` | `ubuntu` | OS type |
| `tags` | `["terraform"]` | Marks Terraform-managed containers |

---

## File Contents

### `modules/lxc/main.tf`

```hcl
resource "proxmox_virtual_environment_container" "this" {
  node_name     = var.node_name
  vm_id         = var.container_id
  description   = var.description
  tags          = var.tags
  started       = true
  start_on_boot = var.on_boot
  unprivileged  = var.unprivileged

  initialization {
    hostname = var.hostname

    ip_config {
      ipv4 {
        address = var.ip_address
        gateway = var.gateway
      }
    }

    user_account {
      password = var.password
      keys     = var.ssh_keys
    }
  }

  cpu {
    cores = var.cpu_cores
  }

  memory {
    dedicated = var.memory_mb
    swap      = var.swap_mb
  }

  disk {
    datastore_id = var.datastore_id
    size         = var.disk_size_gb
  }

  network_interface {
    name     = "eth0"
    bridge   = var.network_bridge
    firewall = var.firewall
  }

  operating_system {
    template_file_id = var.template_file_id
    type             = var.os_type
  }

  features {
    nesting = var.nesting
  }
}
```

---

## How to Use This Module

**Minimal example (DHCP, all defaults):**
```hcl
module "dev_app_01" {
  source   = "../../../modules/lxc"
  hostname = "dev-app-01"
  password = "changeme123"
}
```

**Custom example (static IP, more resources):**
```hcl
module "dev_db_01" {
  source       = "../../../modules/lxc"
  hostname     = "dev-db-01"
  ip_address   = "10.20.10.70/24"
  gateway      = "10.20.10.1"
  password     = "changeme123"
  cpu_cores    = 2
  memory_mb    = 1024
  disk_size_gb = 20
  tags         = ["terraform", "dev", "database"]
}
```

**With Docker support (nesting enabled):**
```hcl
module "dev_docker_01" {
  source     = "../../../modules/lxc"
  hostname   = "dev-docker-01"
  ip_address = "10.20.10.71/24"
  gateway    = "10.20.10.1"
  password   = "changeme123"
  nesting    = true
  memory_mb  = 2048
  tags       = ["terraform", "dev", "docker"]
}
```

---

## State Backend

Each stack has its own independent state file in GitLab:

| Stack | State Name |
|-------|-----------|
| `environments/dev/vms` | `dev-vms` |
| `environments/dev/lxc` | `dev-lxc` |

---

## Pipeline Jobs

The pipeline was updated to handle both stacks independently:

| Job | Stack | Stage |
|-----|-------|-------|
| `validate-dev-vms` | dev/vms | validate |
| `validate-dev-lxc` | dev/lxc | validate |
| `plan-dev-vms` | dev/vms | plan |
| `plan-dev-lxc` | dev/lxc | plan |
| `apply-dev-vms` | dev/vms | apply (manual) |
| `apply-dev-lxc` | dev/lxc | apply (manual) |

---

## Known Issues Encountered

| Issue | Cause | Fix |
|-------|-------|-----|
| `WARN: Systemd 255 detected` | Nesting not enabled | Set `nesting = true` if running Docker or systemd services inside the container |

---

## Notes

- LXC containers do not need a manually built template — Proxmox pulls from the downloaded template file
- Each container gets its own `.tf` file in `environments/dev/lxc/`
- Enable `nesting = true` for any container that will run Docker
- The `password` variable is marked `sensitive = true` — it will never appear in Terraform logs

---

## Next Task

**Task 09 — Staging and Production Environments**
