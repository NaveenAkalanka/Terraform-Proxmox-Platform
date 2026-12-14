# What the module does with good input: build modes, cloud-init, pool, outputs.
# Mock provider and fake values only: nothing is contacted or created.

mock_provider "proxmox" {}

variables {
  vm_name     = "dev-test-01"
  vm_id       = 9101
  template_id = 9000
  tags        = ["dev", "test"]
}

run "clone_mode_copies_the_template" {
  command = plan

  assert {
    condition     = proxmox_virtual_environment_vm.this.clone[0].vm_id == 9000 && proxmox_virtual_environment_vm.this.clone[0].full
    error_message = "Clone mode must make a full clone of template_id."
  }

  assert {
    condition     = length(proxmox_virtual_environment_vm.this.initialization) == 0
    error_message = "Cloud-init must stay off unless cloud_init_enabled = true."
  }
}

run "direct_image_mode_imports_the_disk" {
  command = plan

  variables {
    template_id          = null
    direct_image_enabled = true
    direct_image_id      = "local:import/debian-13.qcow2"
  }

  assert {
    condition     = length(proxmox_virtual_environment_vm.this.clone) == 0
    error_message = "Direct image mode must not clone a template."
  }

  assert {
    condition     = proxmox_virtual_environment_vm.this.disk[0].import_from == "local:import/debian-13.qcow2"
    error_message = "Direct image mode must import the disk from direct_image_id."
  }
}

run "cloud_init_creates_the_built_in_user" {
  command = plan

  variables {
    cloud_init_enabled = true
    cloud_init_user    = "example-user"
  }

  assert {
    condition     = proxmox_virtual_environment_vm.this.initialization[0].user_account[0].username == "example-user"
    error_message = "Without a user-data snippet, cloud_init_user must be created."
  }
}

run "user_data_snippet_replaces_the_built_in_user" {
  command = plan

  variables {
    cloud_init_enabled           = true
    cloud_init_user              = "example-user"
    cloud_init_user_data_file_id = "local:snippets/user.yaml"
  }

  assert {
    condition     = length(proxmox_virtual_environment_vm.this.initialization[0].user_account) == 0
    error_message = "With a user-data snippet, the built-in user must not be set."
  }
}

run "environment_tag_picks_the_pool" {
  command = plan

  variables {
    tags = ["web", "stage"]
  }

  assert {
    condition     = proxmox_virtual_environment_vm.this.pool_id == "stage"
    error_message = "The pool must be the environment tag, wherever it is in the list."
  }
}

run "names_ids_and_outputs" {
  command = plan

  assert {
    condition     = output.vm_name == "dev-test-01"
    error_message = "The vm_name output must match the input."
  }

  assert {
    condition     = output.vm_id == 9101
    error_message = "The vm_id output must match the input."
  }

  assert {
    condition     = output.node_name == "pve-node-01"
    error_message = "The VM must land on the default node."
  }
}
