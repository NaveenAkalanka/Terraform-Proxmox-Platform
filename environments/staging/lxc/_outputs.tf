output "containers" {
  description = "Containers in this stack: hostname => id, IP, gateway"
  value = {
    (module.staging-web-01.hostname) = {
      id      = module.staging-web-01.container_id
      ip      = module.staging-web-01.ip_address
      gateway = module.staging-web-01.gateway
    }
  }
}
