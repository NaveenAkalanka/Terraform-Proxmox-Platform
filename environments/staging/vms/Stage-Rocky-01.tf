# Dummy showcase instance. Not connected to real infrastructure.
module "stage-rocky-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0"

  vm_name              = "Stage-Rocky-01"
  vm_id                = 331
  direct_image_enabled = true
  direct_image_id      = "local:import/Rocky-9-GenericCloud-Base-9.8-20260525.0.x86_64.qcow2"
  cpu_type             = "host" # Rocky needs newer CPU features than the default model

  cpu_cores    = 1
  memory_mb    = 1024
  disk_size_gb = 10
  on_boot      = false

  cloud_init_enabled      = true
  cloud_init_upgrade      = true
  cloud_init_user         = "rocky"
  cloud_init_ssh_keys     = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]
  cloud_init_ipv4_address = "10.20.30.49/24"
  cloud_init_ipv4_gateway = "10.20.30.1"

  tags        = ["stage"]
  description = "Dummy: direct Rocky 9 image, CPU type host"
}
