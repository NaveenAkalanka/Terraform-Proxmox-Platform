# Dummy showcase instance. Not connected to real infrastructure.
module "dev-alpine-ci-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0"

  vm_name     = "Dev-Alpine-CI-01"
  vm_id       = 131
  template_id = local.alpine_template_id # looked up by name (_lookups.tf)

  cpu_cores    = 1
  memory_mb    = 512
  disk_size_gb = 2
  on_boot      = false

  cloud_init_enabled      = true
  cloud_init_upgrade      = false
  cloud_init_user         = "alpine"
  cloud_init_ssh_keys     = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]
  cloud_init_ipv4_address = "10.20.30.138/24"
  cloud_init_ipv4_gateway = "10.20.30.1"

  tags        = ["dev"]
  description = "Dummy: template clone + cloud-init (static IP)"
}
