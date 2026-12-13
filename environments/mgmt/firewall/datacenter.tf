# =============================================================================
# Datacenter firewall options (the main switch)
# =============================================================================
# ONE per Proxmox cluster: this stack is the only owner. Never declare it
# anywhere else.
#
# Turning this on does NOT filter guests: a VM/CT is only filtered when its
# own firewall option AND its NIC firewall flag are both on.
# =============================================================================

resource "proxmox_virtual_environment_cluster_firewall" "datacenter" {
  enabled = true

  # Explicit on purpose: the provider default for input_policy is DROP.
  # ACCEPT keeps the host fully reachable while we build rules.
  input_policy  = "ACCEPT"
  output_policy = "ACCEPT"


  # Explicit on purpose: the provider default is false, Proxmox's is true.
  # Needed for MAC spoofing protection on guests with their firewall on.
  ebtables = true
}