terraform {
  # validation rules that refer to other variables need Terraform 1.9+
  required_version = ">= 1.9.0"

  required_providers {
    proxmox = {
      source = "bpg/proxmox"
      # Floor: the oldest version this module was tested with (proxmox_pool_membership).
      # Ceiling: 0.x minor bumps may break, so stay below 1.0.
      # The CALLER pins the exact version in its lock file.
      version = ">= 0.115.0, < 1.0.0"
    }
  }
}
