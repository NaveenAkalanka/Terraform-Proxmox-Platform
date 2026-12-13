# Dummy showcase instance. Not connected to real infrastructure.
# Cattle: identical containers from one map (Task 15). Remove an entry to remove one.
locals {
  dev_workers = {
    "Dev-Worker-01" = { id = 121, ip = "10.20.30.136/24" }
    "Dev-Worker-02" = { id = 122, ip = "10.20.30.137/24" }
  }
}

module "dev-workers" {
  source   = "gitlab.com/example-org/lxc/proxmox"
  version  = "1.2.1"
  for_each = local.dev_workers

  hostname     = each.key
  container_id = each.value.id
  ip_address   = each.value.ip
  cpu_cores    = 1
  memory_mb    = 256
  disk_size_gb = 4
  on_boot      = false
  tags         = ["dev", "worker"]
  description  = "Dummy: worker from the dev_workers map"
  password     = var.lxc_password
}
