# Vendor data: added ON TOP of Proxmox's user/key/hostname.
# Use with: cloud_init_vendor_data_file_id = "local:snippets/guest-agent.yaml"
# Works on systemd distros (Debian, Ubuntu, Rocky). Not Alpine (OpenRC).
resource "proxmox_virtual_environment_file" "guest_agent" {
  content_type = "snippets"
  datastore_id = "local"
  node_name    = "pve-node-01"

  source_raw {
    file_name = "guest-agent.yaml"
    data      = <<-EOT
      #cloud-config
      package_update: true
      packages:
        - qemu-guest-agent
      runcmd:
        - systemctl start qemu-guest-agent
    EOT
  }
}

# User data (dummy showcase snippet): REPLACES Proxmox's generated user section,
# so it must create the user and key itself. Use with:
#   cloud_init_user_data_file_id = "local:snippets/ops-user-data.yaml"
resource "proxmox_virtual_environment_file" "ops_user_data" {
  content_type = "snippets"
  datastore_id = "local"
  node_name    = "pve-node-01"

  source_raw {
    file_name = "ops-user-data.yaml"
    data      = <<-EOT
      #cloud-config
      users:
        - name: ops
          groups: [sudo]
          shell: /bin/bash
          sudo: ["ALL=(ALL) NOPASSWD:ALL"]
          ssh_authorized_keys:
            - ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal
      package_update: true
      packages:
        - qemu-guest-agent
        - htop
      runcmd:
        - systemctl start qemu-guest-agent
    EOT
  }
}

output "snippets" {
  description = "Cloud-init snippets: name => file ID (vendor data: cloud_init_vendor_data_file_id)"
  value = {
    guest_agent   = proxmox_virtual_environment_file.guest_agent.id
    ops_user_data = proxmox_virtual_environment_file.ops_user_data.id
  }
}