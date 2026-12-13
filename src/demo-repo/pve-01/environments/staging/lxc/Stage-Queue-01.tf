# Dummy showcase instance. Not connected to real infrastructure.
module "stage-queue-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # staging: must match what prod runs next

  hostname         = "Stage-Queue-01"
  container_id     = 321
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  cpu_cores        = 1
  memory_mb        = 768
  disk_size_gb     = 8
  ip_address       = "dhcp"
  os_type          = "ubuntu"
  tags             = ["stage"]
  description      = "Dummy: message queue (DHCP, no swap)"
  password         = var.lxc_password
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]

  swap_mb = 0
  on_boot = false
}
