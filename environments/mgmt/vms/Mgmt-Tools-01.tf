# Dummy showcase instance. Not connected to real infrastructure.
# Custom user-data snippet: the snippet creates the user, Proxmox doesn't.
# Image and snippet come from resources in this same stack, so Terraform
# creates them first (implicit dependency).
module "mgmt-tools-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0"

  vm_name = "Mgmt-Tools-01"
  vm_id   = 3030

  direct_image_enabled = true
  direct_image_id      = proxmox_download_file.debian_13_20261026.id

  cpu_cores    = 2
  memory_mb    = 2048
  disk_size_gb = 8
  on_boot      = true

  cloud_init_enabled           = true
  cloud_init_upgrade           = false
  cloud_init_user_data_file_id = proxmox_virtual_environment_file.ops_user_data.id
  cloud_init_ipv4_address      = "10.20.30.32/24"
  cloud_init_ipv4_gateway      = "10.20.30.1"

  agent_enabled = true

  tags        = ["mgmt"]
  description = "Dummy: tools VM, direct Debian image + custom user-data snippet"
}
