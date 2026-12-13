import {
  to = proxmox_virtual_environment_vm.import_vm
  id = "pve-node-01/20010"
}
resource "proxmox_virtual_environment_vm" "import_vm" {
  acpi                                 = true
  bios                                 = "seabios"
  boot_order                           = ["scsi1", "scsi0", "ide2", "net0"]
  delete_unreferenced_disks_on_destroy = true
  description                          = "Imported VM\nBuilt by hand for Task 11"
  hook_script_file_id                  = null
  keyboard_layout                      = "en-us"
  kvm_arguments                        = null
  mac_addresses                        = ["BC:24:11:00:00:01", "BC:24:11:00:00:02"]
  machine                              = null
  migrate                              = false
  name                                 = "Import-VM"
  network_device {
    bridge       = "vmbr0"
    disconnected = false
    firewall     = true
    mac_address  = "BC:24:11:00:00:01"
    model        = "virtio"
    mtu          = 0
    queues       = 0
    rate_limit   = 0
    trunks       = ""
    vlan_id      = 0
  }

  network_device {
    bridge       = "vmbr0"
    disconnected = true
    firewall     = false
    mac_address  = "BC:24:11:00:00:02"
    model        = "e1000"
    mtu          = 0
    queues       = 0
    rate_limit   = 0
    trunks       = ""
    vlan_id      = 0
  }
  node_name           = "pve-node-01"
  on_boot             = false
  pool_id             = null
  protection          = true
  purge_on_destroy    = true
  reboot              = false
  reboot_after_update = true
  scsi_hardware       = "virtio-scsi-single"
  started             = false
  stop_on_destroy     = false
  tablet_device       = true
  tags                = ["dev"]
  template            = false
  timeout_clone       = 1800
  timeout_create      = 1800
  timeout_migrate     = 1800
  timeout_reboot      = 1800
  timeout_shutdown_vm = 1800
  timeout_start_vm    = 1800
  timeout_stop_vm     = 300
  vm_id               = 20010
  cpu {
    affinity     = null
    architecture = null
    cores        = 1
    flags        = []
    hotplugged   = 0
    limit        = 0
    numa         = true
    sockets      = 2
    type         = "x86-64-v2-AES"
  }
  disk {
    aio               = "io_uring"
    backup            = true
    cache             = "none"
    datastore_id      = "local"
    discard           = "ignore"
    file_format       = "qcow2"
    file_id           = null
    import_from       = null
    interface         = "scsi0"
    iothread          = true
    path_in_datastore = "20010/vm-20010-disk-0.qcow2"
    replicate         = true
    serial            = null
    size              = 2
    ssd               = false
  }
  disk {
    aio               = "io_uring"
    backup            = true
    cache             = "none"
    datastore_id      = "local-lvm"
    discard           = "ignore"
    file_format       = "raw"
    file_id           = null
    import_from       = null
    interface         = "scsi1"
    iothread          = true
    path_in_datastore = "vm-20010-disk-0"
    replicate         = true
    serial            = null
    size              = 5
    ssd               = false
  }
  initialization {
    datastore_id = "local-lvm"
    interface    = "ide0"
    upgrade      = true
    dns {
      domain  = "example.internal"
      servers = ["1.1.1.1", "8.8.8.8"]
    }
    ip_config {
      ipv4 {
        address = "dhcp"
        gateway = null
      }
    }
    ip_config {
      ipv4 {
        address = "dhcp"
        gateway = null
      }
    }
    user_account {
      keys     = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]
      password = null # sensitive
      username = "ubuntu"
    }
  }
  memory {
    dedicated      = 2048
    floating       = 1024
    hugepages      = null
    keep_hugepages = false
    shared         = 0
  }
  operating_system {
    type = "l26"
  }
  serial_device {
    device = "socket"
  }
  startup {
    down_delay = -1
    order      = 3
    up_delay   = 30
  }

  lifecycle {
    prevent_destroy = true
  }


}

# Put Import-VM in the pool named by its environment tag (pools: mgmt/vms).
# Plain resource, so it doesn't get the module's automatic membership.
# one(...) fails the plan if the VM has no environment tag, or more than one.
resource "proxmox_pool_membership" "import_vm" {
  pool_id = one([for t in proxmox_virtual_environment_vm.import_vm.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)])
  vm_id   = proxmox_virtual_environment_vm.import_vm.vm_id
}
