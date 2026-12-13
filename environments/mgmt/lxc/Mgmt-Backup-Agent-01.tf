# Dummy showcase instance. Not connected to real infrastructure.
module "mgmt-backup-agent-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # mgmt is pinned like prod

  hostname         = "Mgmt-Backup-Agent-01"
  container_id     = 3014
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  cpu_cores        = 1
  memory_mb        = 512
  disk_size_gb     = 8
  ip_address       = "dhcp"
  os_type          = "ubuntu"
  tags             = ["mgmt"]
  description      = "Dummy: utility container (DHCP)"
  password         = var.lxc_password
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]

  unprivileged = true
  on_boot      = true
}
