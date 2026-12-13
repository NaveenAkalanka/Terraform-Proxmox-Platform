locals {
  # The ONE environment tag (guaranteed by the tags validation rule) = pool name
  env_pool = one([for t in var.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)])
}

resource "proxmox_virtual_environment_vm" "this" {
  name      = var.vm_name
  node_name = var.node_name
  vm_id     = var.vm_id
  # Born in its environment's pool (Task 27): environment tokens may only create
  # machines INSIDE their pool. Ignored after creation (lifecycle below):
  # changing pool_id on an existing VM can force Terraform to rebuild it.
  pool_id     = local.env_pool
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

      # Custom cloud-init snippet (local:snippets/...). When set, Proxmox does NOT
      # generate its own user section, so the snippet must create the user itself.
      user_data_file_id = var.cloud_init_user_data_file_id
      # Vendor data snippet: ADDED on top of Proxmox's own user/key/hostname.
      vendor_data_file_id = var.cloud_init_vendor_data_file_id

      # Built-in user/password/keys: only when NO snippet is used
      dynamic "user_account" {
        for_each = var.cloud_init_user_data_file_id == null ? [1] : []
        content {
          username = var.cloud_init_user
          password = var.cloud_init_password
          keys     = var.cloud_init_ssh_keys
        }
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

    import_from = var.direct_image_enabled ? var.direct_image_id : null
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

  lifecycle {
    ignore_changes = [pool_id]
  }
}


# Pool membership is set at CREATION now (pool_id on the VM, Task 27),
# not by a separate resource. For VMs created before 1.2.0, Terraform
# only FORGETS the old membership resource: nobody is removed from a pool.
removed {
  from = proxmox_pool_membership.this

  lifecycle {
    destroy = false
  }
}
