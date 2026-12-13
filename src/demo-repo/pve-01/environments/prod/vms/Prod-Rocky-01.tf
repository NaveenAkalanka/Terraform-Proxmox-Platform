# Dummy showcase instance. Not connected to real infrastructure.
module "prod-rocky-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0"

  vm_name              = "Prod-Rocky-01"
  vm_id                = 3021
  direct_image_enabled = true
  direct_image_id      = "local:import/Rocky-9-GenericCloud-Base-9.8-20260525.0.x86_64.qcow2"
  cpu_type             = "host"

  cpu_cores    = 2
  memory_mb    = 2048
  disk_size_gb = 10
  on_boot      = true

  cloud_init_enabled      = true
  cloud_init_upgrade      = true
  cloud_init_user         = "rocky"
  cloud_init_ssh_keys     = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]
  cloud_init_ipv4_address = "10.20.30.43/24"
  cloud_init_ipv4_gateway = "10.20.30.1"

  tags        = ["prod"]
  description = "Dummy: direct Rocky 9 image"
}
