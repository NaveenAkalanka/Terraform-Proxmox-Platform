# =============================================================================
# LXC templates on Proxmox (local:vztmpl/...), owned by THIS stack only.
# Containers use them BY NAME: template_file_id = "local:vztmpl/<file name>"
#
# WARNING: removing a block here DELETES the file from Proxmox.
# Only remove a template when no container file uses its name any more.
#
# Same rules as _images.tf: a pinned version, the version in the resource name.
# Available versions, on the host: pveam available --section system
# Docs: task-26-disaster-recovery.md
# =============================================================================

resource "proxmox_download_file" "lxc_ubuntu_24_04_2" {
  content_type       = "vztmpl"
  datastore_id       = "local"
  node_name          = "pve-node-01"
  url                = "https://download.proxmox.com/images/system/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  file_name          = "ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
  checksum           = "75a827c4ea4b2bef42e0521f51ed869e398f56b0e6b131c3cd5d284a2e0e08b5"
  checksum_algorithm = "sha256"
  overwrite          = false
  upload_timeout     = 1800

}

output "lxc_templates" {
  description = "LXC templates managed here: use as template_file_id"
  value       = { ubuntu_24_04 = proxmox_download_file.lxc_ubuntu_24_04_2.id }
}
