# =============================================================================
# Cloud images on Proxmox (local:import/...), owned by THIS stack only.
# =============================================================================
# Other stacks use them BY NAME (a stack can't reference another stack's
# resources):
#   direct_image_id = "local:import/<file name from the images output>"
#
# WARNING: removing a resource block here DELETES the file from Proxmox.
# Only remove an image when no code uses its file name any more.
#
# How to add an image:
#   1. Find a PINNED version link (not "latest"/"current"), e.g. on the host:
#        curl -s <download folder URL> | grep -oE '<file pattern>' | sort -u | tail -3
#   2. Copy a block below. Put the version in the resource name
#      (debian_13_20261026), never reuse an old block for a new version:
#      changing the URL replaces the file and breaks anything using the old one.
#   3. overwrite = false       pinned file never changes; dated links may vanish
#      upload_timeout = 3600   big images are slow (GitLab job limit: 60 min)
#   4. Link ends in .img? Add file_name = "<name>.qcow2" (import needs .qcow2)
#   5. Add it to the images output at the bottom
#   6. Add at most two images per apply (downloads share bandwidth)
#   7. A same-named file already on Proxmox? Add overwrite_unmanaged = true
#      for the first apply only (import doesn't work for downloaded files)
#
# Docs: task-17-terraform-managed-cloud-images.md
# =============================================================================

resource "proxmox_download_file" "alpine_3_24_2" {
  content_type   = "import"
  datastore_id   = "local"
  node_name      = "pve-node-01"
  url            = "https://dl-cdn.alpinelinux.org/alpine/v3.24/releases/cloud/alpine-3.24.2-x86_64-cloudinit-r0.qcow2"
  file_name      = "alpine-3.24.2-x86_64-cloudinit-r0.qcow2"
  overwrite      = false
  upload_timeout = 3600
}

resource "proxmox_download_file" "debian_13_20261026" {
  content_type   = "import"
  datastore_id   = "local"
  node_name      = "pve-node-01"
  url            = "https://cloud.debian.org/images/cloud/trixie/20261026-2643/debian-13-generic-amd64-20261026-2643.qcow2"
  overwrite      = false
  upload_timeout = 3600
}

resource "proxmox_download_file" "ubuntu_noble_20261017" {
  content_type   = "import"
  datastore_id   = "local"
  node_name      = "pve-node-01"
  url            = "https://cloud-images.ubuntu.com/noble/20261017/noble-server-cloudimg-amd64.img"
  file_name      = "ubuntu-noble-server-cloudimg-amd64-20261017.qcow2" # .img renamed: import needs .qcow2
  overwrite      = false
  upload_timeout = 3600
}

resource "proxmox_download_file" "rocky_9_8" {
  content_type   = "import"
  datastore_id   = "local"
  node_name      = "pve-node-01"
  url            = "https://dl.rockylinux.org/pub/rocky/9/images/x86_64/Rocky-9-GenericCloud-Base-9.8-20260525.0.x86_64.qcow2"
  overwrite      = false
  upload_timeout = 3600
}

resource "proxmox_download_file" "rocky_10_2" {
  content_type   = "import"
  datastore_id   = "local"
  node_name      = "pve-node-01"
  url            = "https://dl.rockylinux.org/pub/rocky/10/images/x86_64/Rocky-10-GenericCloud-Base-10.2-20260525.0.x86_64.qcow2"
  overwrite      = false
  upload_timeout = 3600
}

output "images" {
  description = "Cloud images on Proxmox: name => file ID to use as direct_image_id"
  value = {
    alpine_3_24_2         = proxmox_download_file.alpine_3_24_2.id
    debian_13_20261026    = proxmox_download_file.debian_13_20261026.id
    ubuntu_noble_20261017 = proxmox_download_file.ubuntu_noble_20261017.id
    rocky_9_8             = proxmox_download_file.rocky_9_8.id
    rocky_10_2            = proxmox_download_file.rocky_10_2.id
  }
}