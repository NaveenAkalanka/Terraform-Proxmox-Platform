locals {
  # DHCP: the router provides the gateway, so don't set one.
  # Static IP: use the gateway the instance gave, otherwise the .1 of its own network.
  gateway = var.ip_address == "dhcp" ? null : coalesce(var.gateway, cidrhost(var.ip_address, 1))

  # The ONE environment tag (guaranteed by the tags validation rule) = pool name
  env_pool = one([for t in var.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)])
}

resource "proxmox_virtual_environment_container" "this" {
  node_name = var.node_name
  vm_id     = var.container_id
  # Born in its environment's pool (Task 27): environment tokens may only create
  # machines INSIDE their pool. Ignored after creation (lifecycle below):
  # changing pool_id on an existing container can force Terraform to rebuild it.
  pool_id       = local.env_pool
  description   = var.description
  tags          = var.tags
  started       = true
  start_on_boot = var.on_boot
  unprivileged  = var.unprivileged
  protection    = var.protection
  lifecycle {
    ignore_changes = [device_passthrough, pool_id]
  }

  initialization {
    hostname = var.hostname

    ip_config {
      ipv4 {
        address = var.ip_address
        gateway = local.gateway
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

  dynamic "device_passthrough" {
    for_each = var.device_passthrough
    content {
      path = device_passthrough.value.path
      mode = device_passthrough.value.mode
    }
  }

}

# Pool membership is set at CREATION now (pool_id on the container, Task 27),
# not by a separate resource. For containers created before 1.2.0, Terraform
# only FORGETS the old membership resource: nobody is removed from a pool.
removed {
  from = proxmox_pool_membership.this

  lifecycle {
    destroy = false
  }
}

# -----------------------------------------------------------------------------
# Guest firewall (switch #2). Only created when firewall_enabled = true.
# Rules first, then the switch: so there's never a moment with the firewall on
# and no rules (= everything dropped).
# -----------------------------------------------------------------------------

resource "proxmox_virtual_environment_firewall_rules" "this" {
  count = var.firewall_enabled ? 1 : 0

  node_name    = var.node_name
  container_id = proxmox_virtual_environment_container.this.vm_id

  dynamic "rule" {
    for_each = var.security_groups
    content {
      security_group = rule.value
      comment        = "Managed by Terraform"
    }
  }
}

resource "proxmox_virtual_environment_firewall_options" "this" {
  count = var.firewall_enabled ? 1 : 0

  node_name    = var.node_name
  container_id = proxmox_virtual_environment_container.this.vm_id

  enabled       = true
  input_policy  = "DROP"
  output_policy = "ACCEPT"
  macfilter     = true                     # MAC spoofing protection (needs datacenter ebtables)
  dhcp          = var.ip_address == "dhcp" # let DHCP replies in, only if the container uses DHCP
  radv          = false                    # never let a container announce itself as an IPv6 router (provider default: true)

  depends_on = [proxmox_virtual_environment_firewall_rules.this]

  lifecycle {
    precondition {
      condition     = var.firewall && length(var.security_groups) > 0
      error_message = "firewall_enabled needs firewall = true (NIC flag) and at least one security group, or the container would drop all traffic."
    }
  }
}
