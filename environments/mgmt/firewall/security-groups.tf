# =============================================================================
# Security groups: named rule lists any guest can join
# =============================================================================

resource "proxmox_virtual_environment_cluster_firewall_security_group" "base" {
  name    = "base"
  comment = "Managed by Terraform: SSH from admins, ping from LAN"

  rule {
    type    = "in"
    action  = "ACCEPT"
    proto   = "tcp"
    dport   = "22"
    source  = "+${proxmox_virtual_environment_firewall_ipset.admins.name}"
    comment = "SSH from admins"
  }

  rule {
    type    = "in"
    action  = "ACCEPT"
    macro   = "Ping"
    source  = "10.20.30.0/24"
    comment = "Ping from LAN"
  }
}