variable "hostname" {
  type        = string
  description = "Hostname of the container"

  validation {
    condition     = can(regex("^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$", var.hostname))
    error_message = "hostname may contain letters, digits and hyphens only, must not start or end with a hyphen, and must be at most 63 characters. Got: \"${var.hostname}\"."
  }
}

variable "node_name" {
  type        = string
  description = "Proxmox node name"
  default     = "pve-node-01"

  validation {
    condition     = can(regex("^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$", var.node_name))
    error_message = "node_name may contain letters, digits and hyphens only, must not start or end with a hyphen, and must be at most 63 characters. Got: \"${var.node_name}\"."
  }
}

variable "container_id" {
  type        = number
  description = "Container ID. Leave null to auto-assign"
  default     = null

  validation {
    condition     = var.container_id == null || try(var.container_id >= 100 && var.container_id <= 999999999, false)
    error_message = "container_id must be between 100 and 999999999 (Proxmox limit). Got: ${coalesce(var.container_id, "null")}."
  }
}

variable "template_file_id" {
  type        = string
  description = "LXC template to use"
  default     = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
}

variable "cpu_cores" {
  type        = number
  description = "Number of CPU cores"
  default     = 1

  validation {
    condition     = var.cpu_cores >= 1
    error_message = "cpu_cores must be at least 1. Got: ${var.cpu_cores}."
  }
}

variable "memory_mb" {
  type        = number
  description = "Memory in MB"
  default     = 512

  validation {
    condition     = var.memory_mb >= 128
    error_message = "memory_mb is in MB and must be at least 128. Got: ${var.memory_mb}."
  }
}

variable "swap_mb" {
  type        = number
  description = "Swap in MB"
  default     = 512
}

variable "disk_size_gb" {
  type        = number
  description = "Disk size in GB"
  default     = 8

  validation {
    condition     = var.disk_size_gb >= 1
    error_message = "disk_size_gb must be at least 1. Got: ${var.disk_size_gb}."
  }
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

variable "ip_address" {
  type        = string
  description = "IP address with CIDR. Use 'dhcp' for DHCP"
  default     = "dhcp"

  validation {
    condition     = var.ip_address == "dhcp" || can(cidrhost(var.ip_address, 0))
    error_message = "ip_address must be \"dhcp\" or an IPv4 address with a prefix, like \"10.20.30.60/24\". Got: \"${var.ip_address}\"."
  }
}

variable "gateway" {
  type        = string
  description = "Network gateway. Not needed for DHCP"
  default     = null

  validation {
    condition     = var.gateway == null || can(cidrhost("${var.gateway}/32", 0))
    error_message = "gateway must be empty (null) or a plain IPv4 address without a prefix, like \"10.20.30.1\"."
  }
}

variable "password" {
  type        = string
  description = "Root password for the container"
  sensitive   = true
  default     = null
}

variable "ssh_keys" {
  type        = list(string)
  description = "SSH public keys"
  default     = []
}

variable "on_boot" {
  type        = bool
  description = "Start container automatically on host boot"
  default     = true
}

variable "unprivileged" {
  type        = bool
  description = "Run as unprivileged container"
  default     = true
}

variable "nesting" {
  type        = bool
  description = "Enable nesting (required for Docker inside LXC)"
  default     = false
}

variable "firewall" {
  type        = bool
  description = "Enable firewall on network interface"
  default     = true
}

variable "os_type" {
  type        = string
  description = "OS type"
  default     = "ubuntu"
}

variable "tags" {
  type        = list(string)
  description = "Tags to apply to the container"

  validation {
    condition     = try(length([for t in var.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)]), 0) == 1
    error_message = "tags must contain exactly one environment tag: dev, mgmt, prod or stage."
  }
}

variable "description" {
  type        = string
  description = "Container description"
  default     = "Managed by Terraform"
}

variable "device_passthrough" {
  type = list(object({
    path = string
    mode = optional(string)
  }))
  default     = []
  description = "Devices to pass through to the container"
}

variable "protection" {
  type        = bool
  description = "Proxmox protection: blocks deletion of this container from any tool (Terraform, UI, CLI)"
  default     = false
}

variable "firewall_enabled" {
  type        = bool
  description = "Turn on the container's own firewall (switch #2). Incoming traffic is DROPPED unless a security group allows it."
  default     = false
}

variable "security_groups" {
  type        = list(string)
  description = "Datacenter security groups this container joins, e.g. [\"base\"]. Owned by the mgmt/firewall stack."
  default     = []

  validation {
    condition     = alltrue([for g in var.security_groups : can(regex("^[a-z][a-z0-9-]*$", g))])
    error_message = "security group names are lowercase letters, digits and '-', starting with a letter."
  }
}
