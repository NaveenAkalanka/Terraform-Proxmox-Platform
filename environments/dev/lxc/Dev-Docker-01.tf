# Dummy showcase instance. Not connected to real infrastructure.
module "dev-docker-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # dev: newest version first

  hostname         = "Dev-Docker-01"
  container_id     = 120
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  cpu_cores        = 2
  memory_mb        = 2048
  disk_size_gb     = 16
  ip_address       = "dhcp"
  os_type          = "ubuntu"
  tags             = ["dev"]
  description      = "Dummy: Docker host (DHCP, nesting)"
  password         = var.lxc_password
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]

  # Docker inside LXC needs nesting
  nesting = true
  on_boot = false
}
