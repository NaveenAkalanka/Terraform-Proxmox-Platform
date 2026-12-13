# Dummy showcase instance. Not connected to real infrastructure.
module "dev-clone-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0"

  vm_name     = "Dev-Clone-01"
  vm_id       = 130
  template_id = local.alpine_template_id # looked up by name (_lookups.tf)

  cpu_cores    = 1
  memory_mb    = 512
  disk_size_gb = 2
  on_boot      = false
  # mode: plain template clone, no cloud-init

  tags        = ["dev"]
  description = "Dummy: plain clone of the Alpine template"
}
