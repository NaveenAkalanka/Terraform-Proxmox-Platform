# Dummy showcase instance. Not connected to real infrastructure.
module "prod-cache-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # prod is pinned: move it on purpose

  hostname         = "Prod-Cache-01"
  container_id     = 3012
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  cpu_cores        = 1
  memory_mb        = 1024
  disk_size_gb     = 8
  ip_address       = "10.20.30.41/24"
  os_type          = "ubuntu"
  tags             = ["prod"]
  description      = "Dummy: cache (static IP, no swap)"
  password         = var.lxc_password
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]

  swap_mb = 0
}
