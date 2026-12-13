output "containers" {
  description = "Containers in this stack: hostname => id, IP, gateway"
  value = {
    (module.Prod-App-01.hostname) = {
      id      = module.Prod-App-01.container_id
      ip      = module.Prod-App-01.ip_address
      gateway = module.Prod-App-01.gateway
    }
  }
}
