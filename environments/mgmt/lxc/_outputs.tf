output "containers" {
  description = "Containers in this stack: hostname => id, IP, gateway"
  value = {
    (module.mgmt-ansible-01.hostname) = {
      id      = module.mgmt-ansible-01.container_id
      ip      = module.mgmt-ansible-01.ip_address
      gateway = module.mgmt-ansible-01.gateway
    }
    (module.mgmt-jump-01.hostname) = {
      id      = module.mgmt-jump-01.container_id
      ip      = module.mgmt-jump-01.ip_address
      gateway = module.mgmt-jump-01.gateway
    }
  }
}