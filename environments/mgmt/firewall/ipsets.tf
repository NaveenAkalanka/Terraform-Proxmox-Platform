# =============================================================================
# IP sets: named lists of addresses, used as "+<name>" in rules
# =============================================================================

resource "proxmox_virtual_environment_firewall_ipset" "admins" {
  name    = "admins"
  comment = "Managed by Terraform: machines allowed to SSH into guests"

  cidr {
    name    = "10.20.30.5"
    comment = "Admin PC"
  }

  cidr {
    name    = "10.20.30.29"
    comment = "Mgmt-Jump-01"
  }

  cidr {
    name    = "10.20.30.28"
    comment = "Mgmt-Ansible-01"
  }

  # The CI runner is not listed: pipeline jobs don't need SSH into guests.
}