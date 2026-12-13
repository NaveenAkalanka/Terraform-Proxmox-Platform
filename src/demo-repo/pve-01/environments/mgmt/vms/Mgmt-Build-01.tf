# Dummy showcase instance. Not connected to real infrastructure.
# Direct Ubuntu image + vendor-data snippet: Proxmox sets user/key/IP,
# the snippet only adds the guest agent.
module "mgmt-build-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0"

  vm_name = "Mgmt-Build-01"
  vm_id   = 3031

  direct_image_enabled = true
  direct_image_id      = proxmox_download_file.ubuntu_noble_20261017.id

  cpu_cores    = 2
  memory_mb    = 4096
  disk_size_gb = 20
  on_boot      = false

  cloud_init_enabled             = true
  cloud_init_upgrade             = true
  cloud_init_user                = "ubuntu"
  cloud_init_ssh_keys            = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]
  cloud_init_vendor_data_file_id = proxmox_virtual_environment_file.guest_agent.id
  cloud_init_ipv4_address        = "10.20.30.33/24"
  cloud_init_ipv4_gateway        = "10.20.30.1"

  agent_enabled = true

  tags        = ["mgmt"]
  description = "Dummy: build VM, direct Ubuntu image + vendor-data snippet"
}
