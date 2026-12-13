variable "vm_name" {
  type        = string
  description = "Name of the VM"
}

variable "node_name" {
  type        = string
  description = "Proxmox node name"
  default     = "pve-node-01"
}

variable "vm_id" {
  type        = number
  description = "Proxmox VM ID"
}

variable "template_id" {
  type        = number
  description = "VMID of the Proxmox template to clone from. Required unless direct_image_enabled = true."
  default     = null

  validation {
    condition     = var.direct_image_enabled || var.template_id != null
    error_message = "Clone mode (direct_image_enabled = false) needs template_id: the VMID of the template to clone."
  }
}

variable "cpu_type" {
  type        = string
  description = "Proxmox CPU type"
  default     = "x86-64-v2-AES"
}

variable "cpu_cores" {
  type        = number
  description = "Number of CPU cores"
  default     = 2
}

variable "memory_mb" {
  type        = number
  description = "Memory in MB"
  default     = 2048
}

variable "disk_size_gb" {
  type        = number
  description = "Disk size in GB"
  default     = 20
}

variable "datastore_id" {
  type        = string
  description = "Proxmox storage ID"
  default     = "local-lvm"
}

variable "network_bridge" {
  type        = string
  description = "Network bridge"
  default     = "vmbr0"
}

variable "firewall" {
  type        = bool
  description = "Enable firewall on network device"
  default     = true
}

variable "on_boot" {
  type        = bool
  description = "Start VM automatically on host boot"
  default     = true
}

variable "agent_enabled" {
  type        = bool
  description = "Enable QEMU guest agent"
  default     = false
}

variable "os_type" {
  type        = string
  description = "OS type (l26 for Linux, win11 for Windows etc)"
  default     = "l26"
}

variable "description" {
  type        = string
  description = "VM description"
  default     = "Managed by Terraform"
}

variable "cloud_init_enabled" {
  type        = bool
  description = "Enable Proxmox cloud-init configuration"
  default     = false
}

variable "cloud_init_user" {
  type        = string
  description = "Cloud-init username"
  default     = null
}

variable "cloud_init_password" {
  type        = string
  description = "Cloud-init password"
  default     = null
  sensitive   = true
}

variable "cloud_init_ssh_keys" {
  type        = list(string)
  description = "SSH public keys added by cloud-init"
  default     = []
}

variable "cloud_init_ipv4_address" {
  type        = string
  description = "IPv4 address in CIDR notation or dhcp"
  default     = "dhcp"
}

variable "cloud_init_ipv4_gateway" {
  type        = string
  description = "IPv4 gateway. Leave null when using DHCP"
  default     = null
}

variable "direct_image_enabled" {
  type        = bool
  description = "Create VM directly from an existing Proxmox cloud image instead of cloning a template"
  default     = false
}

variable "direct_image_id" {
  type        = string
  description = "Existing Proxmox import image ID, for example local:import/alpine.qcow2. Required when direct_image_enabled = true."
  default     = null

  validation {
    condition     = !var.direct_image_enabled || var.direct_image_id != null
    error_message = "Direct image mode needs direct_image_id, e.g. \"local:import/debian-13.qcow2\" (see the mgmt/vms \"images\" output)."
  }
}

variable "cloud_init_upgrade" {
  type        = bool
  description = "Enable provider-managed cloud-init package upgrade"
  default     = true
}

variable "cloud_init_user_data_file_id" {
  type        = string
  description = "Custom cloud-init user data snippet, e.g. local:snippets/debian-guest-agent.yaml. When set, cloud_init_user / password / ssh_keys are NOT used: the snippet must create the user."
  default     = null

  validation {
    condition     = var.cloud_init_user_data_file_id == null || can(regex("^[^:]+:snippets/.+", var.cloud_init_user_data_file_id))
    error_message = "cloud_init_user_data_file_id must look like <storage>:snippets/<file>, e.g. local:snippets/debian-guest-agent.yaml."
  }
}

variable "cloud_init_vendor_data_file_id" {
  type        = string
  description = "Cloud-init vendor data snippet (e.g. local:snippets/guest-agent.yaml). Added ON TOP of Proxmox's generated user/keys/hostname, so keep using cloud_init_user and cloud_init_ssh_keys."
  default     = null

  validation {
    condition     = var.cloud_init_vendor_data_file_id == null || can(regex("^[^:]+:snippets/.+", var.cloud_init_vendor_data_file_id))
    error_message = "cloud_init_vendor_data_file_id must look like <storage>:snippets/<file>, e.g. local:snippets/guest-agent.yaml."
  }
}

variable "tags" {
  type        = list(string)
  description = "VM tags. Must include exactly one environment tag (dev, mgmt, prod, stage); it also picks the VM's pool."

  validation {
    condition     = try(length([for t in var.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)]), 0) == 1
    error_message = "tags must contain exactly one environment tag: dev, mgmt, prod or stage."
  }
}
