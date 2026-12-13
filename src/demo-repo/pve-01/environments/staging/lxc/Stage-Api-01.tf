# Dummy showcase instance. Not connected to real infrastructure.
module "stage-api-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # staging: must match what prod runs next

  hostname         = "Stage-Api-01"
  container_id     = 320
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  cpu_cores        = 2
  memory_mb        = 1024
  disk_size_gb     = 8
  ip_address       = "10.20.30.45/24"
  os_type          = "ubuntu"
  tags             = ["stage"]
  description      = "Dummy: API server (guest firewall)"
  password         = var.lxc_password
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]

  firewall_enabled = true
  security_groups  = ["base"]
}
