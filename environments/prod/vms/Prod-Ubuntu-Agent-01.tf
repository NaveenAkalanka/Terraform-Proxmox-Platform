# Dummy showcase instance. Not connected to real infrastructure.
module "prod-ubuntu-agent-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0"

  vm_name              = "Prod-Ubuntu-Agent-01"
  vm_id                = 3020
  direct_image_enabled = true
  direct_image_id      = "local:import/ubuntu-noble-server-cloudimg-amd64-20261017.qcow2"

  cpu_cores    = 2
  memory_mb    = 4096
  disk_size_gb = 20
  on_boot      = true

  cloud_init_enabled             = true
  cloud_init_upgrade             = false
  cloud_init_user                = "ubuntu"
  cloud_init_ssh_keys            = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"]
  cloud_init_ipv4_address        = "10.20.30.42/24"
  cloud_init_ipv4_gateway        = "10.20.30.1"
  cloud_init_vendor_data_file_id = "local:snippets/guest-agent.yaml" # adds the guest agent (mgmt/vms _snippets.tf)

  agent_enabled = true

  tags        = ["prod"]
  description = "Dummy: app server, direct Ubuntu image + guest agent"
}
