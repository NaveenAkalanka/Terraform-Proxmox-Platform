# Dummy showcase instance. Not connected to real infrastructure.
module "dev-web-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # dev: newest version first

  hostname         = "Dev-Web-01"
  container_id     = 119
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  cpu_cores        = 1
  memory_mb        = 512
  disk_size_gb     = 8
  ip_address       = "10.20.30.135/24"
  os_type          = "ubuntu"
  tags             = ["dev"]
  description      = "Dummy: web server (static IP, guest firewall)"
  password         = var.lxc_password
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]

  # pet behind the guest firewall
  firewall_enabled = true
  security_groups  = ["base"]
}
