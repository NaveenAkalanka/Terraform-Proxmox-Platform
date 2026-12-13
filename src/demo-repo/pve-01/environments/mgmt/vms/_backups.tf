# =============================================================================
# Backup jobs (Task 26): one per pool, to the backup storage "backup-nas".
# A machine is backed up because it's in its environment's pool (tag -> pool),
# so new machines are covered without touching this file.
# The storage itself is configured on the host, not in code.
# =============================================================================

locals {
  # Every pool needs a time here, or the plan fails: a new pool must get a
  # backup decision, not be skipped silently. Times are host time (UTC).
  backup_schedule = {
    dev   = "01:00"
    stage = "01:15"
    prod  = "01:30"
    mgmt  = "01:45"
  }
}

resource "proxmox_backup_job" "pool" {
  for_each = proxmox_virtual_environment_pool.env

  id       = "backup-${each.key}"
  pool     = each.value.pool_id
  schedule = local.backup_schedule[each.key]
  storage  = "backup-nas"

  mode          = "snapshot" # machines keep running during the backup
  compress      = "zstd"
  repeat_missed = true # host was off at the scheduled time: run it when it's back
  enabled       = true

  prune_backups = {
    "keep-daily"  = "7"
    "keep-weekly" = "4"
  }

  comment = "Pool ${each.key}: daily, keep 7 daily + 4 weekly (managed by Terraform: mgmt/vms)"
}

output "backup_jobs" {
  description = "Backup jobs: pool => schedule"
  value       = { for k, j in proxmox_backup_job.pool : k => j.schedule }
}
