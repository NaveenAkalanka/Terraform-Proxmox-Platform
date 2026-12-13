# =============================================================================
# Resource pools: one per environment, owned by THIS stack only.
# Names match the environment tags (Task 14 rule), so containers can join
# their pool automatically from their tag.
# WARNING: removing a pool here deletes it in Proxmox. Remove its members first.
# =============================================================================

locals {
  pools = {
    dev   = "Development environment"
    stage = "Staging environment"
    prod  = "Production environment"
    mgmt  = "Management and platform (jump host, ansible, runner)"
  }
}

resource "proxmox_virtual_environment_pool" "env" {
  for_each = local.pools

  pool_id = each.key
  comment = "${each.value} (managed by Terraform: mgmt/vms)"
}

output "pools" {
  description = "Resource pools: pool ID => comment"
  value       = { for id, p in proxmox_virtual_environment_pool.env : id => p.comment }
}


# The Alpine VM template (20001, used by dev/vms/_lookups.tf) was built by hand
# and can't be rebuilt from code. Being in pool "mgmt" puts it in the
# backup-mgmt job (_backups.tf).
# If the template is ever rebuilt with a new VMID, update vm_id here.
resource "proxmox_pool_membership" "alpine_template" {
  pool_id = proxmox_virtual_environment_pool.env["mgmt"].pool_id
  vm_id   = 20001
}
