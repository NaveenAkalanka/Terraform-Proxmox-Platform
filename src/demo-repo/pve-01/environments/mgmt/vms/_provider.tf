provider "proxmox" {
  endpoint  = var.proxmox_endpoint
  api_token = var.proxmox_api_token
  insecure  = true

  # SSH is used ONLY for snippet uploads (the Proxmox API can't upload snippets).
  # Limited Linux user: can write to /var/lib/vz/snippets and nothing else.
  ssh {
    username    = "snippet-upload"
    private_key = file(var.proxmox_ssh_key_path)

    node {
      name    = "pve-node-01"
      address = "10.20.30.10"
    }
  }
}

variable "proxmox_endpoint" {
  type        = string
  description = "Proxmox API URL"
}

variable "proxmox_api_token" {
  type        = string
  description = "Proxmox API token"
  sensitive   = true
}

variable "proxmox_ssh_key_path" {
  type        = string
  description = "Path to the snippet-upload SSH private key (GitLab: File variable; PC: .env)"
  sensitive   = true
}