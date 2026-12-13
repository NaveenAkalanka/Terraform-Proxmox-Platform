module "Prod-App-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # prod is pinned: move it on purpose, after staging has run a new version

  hostname         = "Prod-App-01"                                              # name
  container_id     = 3009                                                       # id
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst" # os
  cpu_cores        = 2                                                          # cpu
  memory_mb        = 4096                                                       # ram
  swap_mb          = 2048                                                       # swap
  disk_size_gb     = 10                                                         # storage
  ip_address       = "10.20.30.39/24"                                           # network
  on_boot          = true                                                       # start at boot
  nesting          = true                                                       # features
  unprivileged     = true                                                       # security
  firewall         = true                                                       # network
  os_type          = "ubuntu"                                                   # os type
  tags             = ["prod"]
  password         = var.lxc_password # access
  ssh_keys         = []               # access
  protection       = true             # Proxmox blocks deletion
}
