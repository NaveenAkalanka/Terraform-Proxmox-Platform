# What the module does with good input: gateway, pool, outputs and firewall.
# Mock provider and fake values only: nothing is contacted or created.

mock_provider "proxmox" {}

variables {
  hostname     = "dev-test-01"
  container_id = 9001
  ip_address   = "10.20.30.60/24"
  tags         = ["dev", "test"]
}

run "gateway_is_worked_out_from_the_ip" {
  command = plan

  assert {
    condition     = output.gateway == "10.20.30.1"
    error_message = "A static IP without a gateway must use the .1 address of its own network."
  }

  assert {
    condition     = proxmox_virtual_environment_container.this.initialization[0].ip_config[0].ipv4[0].gateway == "10.20.30.1"
    error_message = "The container must be given the calculated gateway."
  }
}

run "explicit_gateway_wins" {
  command = plan

  variables {
    gateway = "10.20.30.254"
  }

  assert {
    condition     = output.gateway == "10.20.30.254"
    error_message = "A gateway set by the caller must not be replaced by the calculated one."
  }
}

run "dhcp_has_no_gateway" {
  command = plan

  variables {
    ip_address = "dhcp"
  }

  assert {
    condition     = output.gateway == null
    error_message = "With DHCP the router provides the gateway, so the module must not set one."
  }
}

run "names_ids_and_outputs" {
  command = plan

  assert {
    condition     = output.hostname == "dev-test-01"
    error_message = "The hostname output must match the input."
  }

  assert {
    condition     = output.container_id == 9001
    error_message = "The container_id output must match the input."
  }

  assert {
    condition     = output.node_name == "pve-node-01"
    error_message = "The container must land on the default node."
  }

  assert {
    condition     = output.ip_address == "10.20.30.60/24"
    error_message = "The ip_address output must match the input."
  }
}

run "environment_tag_picks_the_pool" {
  command = plan

  variables {
    tags = ["web", "stage"]
  }

  assert {
    condition     = proxmox_virtual_environment_container.this.pool_id == "stage"
    error_message = "The pool must be the environment tag, wherever it is in the list."
  }

  assert {
    condition     = output.environment == "stage"
    error_message = "The environment output must be the environment tag."
  }
}

run "guest_firewall_is_off_by_default" {
  command = plan

  assert {
    condition     = length(proxmox_virtual_environment_firewall_options.this) == 0 && length(proxmox_virtual_environment_firewall_rules.this) == 0
    error_message = "No firewall resources may be planned unless firewall_enabled = true."
  }
}

run "guest_firewall_drops_incoming_traffic" {
  command = plan

  variables {
    firewall_enabled = true
    security_groups  = ["base", "web"]
  }

  assert {
    condition     = proxmox_virtual_environment_firewall_options.this[0].enabled && proxmox_virtual_environment_firewall_options.this[0].input_policy == "DROP"
    error_message = "The guest firewall must be on and drop incoming traffic by default."
  }

  assert {
    condition     = proxmox_virtual_environment_firewall_rules.this[0].rule[*].security_group == tolist(["base", "web"])
    error_message = "There must be one rule per security group, in the given order."
  }
}

run "guest_firewall_without_a_security_group_is_refused" {
  command = plan

  variables {
    firewall_enabled = true
  }

  expect_failures = [proxmox_virtual_environment_firewall_options.this]
}
