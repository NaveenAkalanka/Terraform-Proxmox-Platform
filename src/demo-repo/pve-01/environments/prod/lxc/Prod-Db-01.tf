# Dummy showcase instance. Not connected to real infrastructure.
module "prod-db-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # prod is pinned: move it on purpose

  hostname         = "Prod-Db-01"
  container_id     = 3011
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  cpu_cores        = 2
  memory_mb        = 2048
  disk_size_gb     = 20
  ip_address       = "10.20.30.40/24"
  os_type          = "ubuntu"
  tags             = ["prod"]
  description      = "Dummy: database (protected, guest firewall)"
  password         = var.lxc_password
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]

  # pet: Proxmox refuses to delete it while protection is on (Task 12)
  protection       = true
  firewall_enabled = true
  security_groups  = ["base"]
}
