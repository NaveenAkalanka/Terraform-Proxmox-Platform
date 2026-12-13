terraform {
  backend "http" {
    address        = "https://gitlab.com/api/v4/projects/40518273/terraform/state/staging-lxc"
    lock_address   = "https://gitlab.com/api/v4/projects/40518273/terraform/state/staging-lxc/lock"
    unlock_address = "https://gitlab.com/api/v4/projects/40518273/terraform/state/staging-lxc/lock"
    lock_method    = "POST"
    unlock_method  = "DELETE"
    retry_wait_min = 5
  }
}