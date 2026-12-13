# Import-LXC (20020) was handed back to manual management (Task 13).
# destroy = false: forget it from state, keep the container running in Proxmox.
removed {
  from = proxmox_virtual_environment_container.import_lxc

  lifecycle {
    destroy = false
  }
}