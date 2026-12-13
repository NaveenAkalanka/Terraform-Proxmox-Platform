# Find the VM template by what it IS (a template with this exact name),
# not by its VMID, which changes if the template is ever rebuilt.
locals {
  alpine_template_name = "alpine-3.24-cloud-template"
}

data "proxmox_virtual_environment_vms" "alpine_template" {
  node_name = "pve-node-01"

  filter {
    name   = "template"
    values = [true]
  }

  filter {
    name   = "name"
    values = [local.alpine_template_name]
  }

  lifecycle {
    postcondition {
      condition     = length(self.vms) == 1
      error_message = "Expected exactly one template named ${local.alpine_template_name}, found ${length(self.vms)}."
    }
  }
}

locals {
  alpine_template_id = one(data.proxmox_virtual_environment_vms.alpine_template.vms[*].vm_id)
}

output "alpine_template_id" {
  description = "VMID of the VM template, looked up by name"
  value       = local.alpine_template_id
}
