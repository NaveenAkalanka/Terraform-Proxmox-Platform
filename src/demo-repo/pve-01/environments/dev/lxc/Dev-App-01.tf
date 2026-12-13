module "dev-app-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # dev: newest version first. Bump here, then staging, then mgmt/prod.

  hostname         = "Dev-App-01"                                               # name
  container_id     = 118                                                        # id
  template_file_id = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst" # os
  cpu_cores        = 2                                                          # cpu
  memory_mb        = 512                                                        # ram
  swap_mb          = 512                                                        # swap
  disk_size_gb     = 8                                                          # storage
  ip_address       = "10.20.30.134/24"                                          # network
  on_boot          = true                                                       # start at boot
  nesting          = true                                                       # features
  unprivileged     = true                                                       # security
  firewall         = true                                                       # network
  firewall_enabled = true                                                       # switch #2: DROP everything except what the groups allow
  security_groups  = ["base"]
  os_type          = "ubuntu" # os type
  tags             = ["dev"]
  password         = var.lxc_password # access
  ssh_keys         = []               # access
}

moved {
  from = module.Dev-App-01
  to   = module.dev-app-01
}
