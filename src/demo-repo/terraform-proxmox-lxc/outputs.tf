output "container_id" {
  description = "The ID of the created container"
  value       = proxmox_virtual_environment_container.this.vm_id
}

output "hostname" {
  description = "The hostname of the container"
  value       = proxmox_virtual_environment_container.this.initialization[0].hostname
}

output "node_name" {
  description = "The Proxmox node the container is on"
  value       = proxmox_virtual_environment_container.this.node_name
}

output "ip_address" {
  description = "Configured IPv4 address with prefix, or \"dhcp\""
  value       = var.ip_address
}

output "gateway" {
  description = "Gateway the container uses: calculated from the IP unless set explicitly. null for DHCP."
  value       = local.gateway
}

output "environment" {
  description = "Environment tag of the container (dev, mgmt, prod, stage). It also names the pool the container is in."
  value       = local.env_pool
}
