module "mgmt-jump-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # mgmt is pinned like prod: move it on purpose, after dev has tried a new version

  hostname         = "Mgmt-Jump-01"                                             # name
  container_id     = 3010                                                       # id
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst" # os
  cpu_cores        = 2                                                          # cpu
  memory_mb        = 1024                                                       # ram
  swap_mb          = 1024                                                       # swap
  disk_size_gb     = 2                                                          # storage
  ip_address       = "10.20.30.29/24"                                           # network
  on_boot          = true                                                       # start at boot
  nesting          = true                                                       # features
  unprivileged     = true                                                       # security
  firewall         = true                                                       # network
  os_type          = "ubuntu"                                                   # os type
  tags             = ["mgmt", ]
  password         = var.lxc_password                                                                                          # access
  ssh_keys         = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"] # access
  protection       = true                                                                                                      # Proxmox blocks deletion
}
