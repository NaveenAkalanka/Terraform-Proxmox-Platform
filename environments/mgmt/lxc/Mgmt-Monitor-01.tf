# Dummy showcase instance. Not connected to real infrastructure.
module "mgmt-monitor-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # mgmt is pinned like prod

  hostname         = "Mgmt-Monitor-01"
  container_id     = 3013
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  cpu_cores        = 1
  memory_mb        = 1024
  disk_size_gb     = 10
  ip_address       = "10.20.30.30/24"
  os_type          = "ubuntu"
  tags             = ["mgmt"]
  description      = "Dummy: monitoring host (nesting, guest firewall)"
  password         = var.lxc_password
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]

  nesting          = true
  firewall_enabled = true
  security_groups  = ["base"]
}
