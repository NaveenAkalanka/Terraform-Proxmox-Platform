# Input rules: every bad value must be rejected at plan time.
# Mock provider and fake values only: nothing is contacted or created.

mock_provider "proxmox" {}

variables {
  hostname     = "dev-test-01"
  container_id = 9001
  ip_address   = "10.20.30.60/24"
  tags         = ["dev", "test"]
}

run "hostname_with_underscore_is_rejected" {
  command = plan

  variables {
    hostname = "bad_hostname"
  }

  expect_failures = [var.hostname]
}

run "node_name_ending_in_hyphen_is_rejected" {
  command = plan

  variables {
    node_name = "pve-node-"
  }

  expect_failures = [var.node_name]
}

run "container_id_below_100_is_rejected" {
  command = plan

  variables {
    container_id = 99
  }

  expect_failures = [var.container_id]
}

run "container_id_above_the_limit_is_rejected" {
  command = plan

  variables {
    container_id = 1000000000
  }

  expect_failures = [var.container_id]
}

run "ip_address_without_prefix_is_rejected" {
  command = plan

  variables {
    ip_address = "10.20.30.60"
    gateway    = "10.20.30.1"
  }

  expect_failures = [var.ip_address]
}

run "gateway_with_prefix_is_rejected" {
  command = plan

  variables {
    gateway = "10.20.30.1/24"
  }

  expect_failures = [var.gateway]
}

run "no_environment_tag_is_rejected" {
  command = plan

  variables {
    tags = ["test"]
  }

  expect_failures = [var.tags]
}

run "two_environment_tags_are_rejected" {
  command = plan

  variables {
    tags = ["dev", "prod"]
  }

  expect_failures = [var.tags]
}

run "security_group_with_capitals_is_rejected" {
  command = plan

  variables {
    security_groups = ["Base"]
  }

  expect_failures = [var.security_groups]
}
