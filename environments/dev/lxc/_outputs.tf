output "containers" {
  description = "Containers in this stack: hostname => id, IP, gateway"
  value = {
    (module.dev-app-01.hostname) = {
      id      = module.dev-app-01.container_id
      ip      = module.dev-app-01.ip_address
      gateway = module.dev-app-01.gateway
    }
  }
}