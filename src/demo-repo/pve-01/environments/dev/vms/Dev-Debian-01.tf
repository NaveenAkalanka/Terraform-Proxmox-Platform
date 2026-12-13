# Dummy showcase instance. Not connected to real infrastructure.
module "dev-debian-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0"

  vm_name              = "Dev-Debian-01"
  vm_id                = 132
  direct_image_enabled = true
  direct_image_id      = "local:import/debian-13-generic-amd64-20261026-2643.qcow2"

  cpu_cores    = 1
  memory_mb    = 1024
  disk_size_gb = 4
  on_boot      = false

  cloud_init_enabled      = true
  cloud_init_upgrade      = true
  cloud_init_user         = "debian"
  cloud_init_ssh_keys     = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]
  cloud_init_ipv4_address = "dhcp"

  tags        = ["dev"]
  description = "Dummy: direct Debian cloud image + cloud-init (DHCP, upgrade)"
}
