# Input rules: every bad value must be rejected at plan time.
# Mock provider and fake values only: nothing is contacted or created.

mock_provider "proxmox" {}

variables {
  vm_name     = "dev-test-01"
  vm_id       = 9101
  template_id = 9000
  tags        = ["dev", "test"]
}

run "clone_without_template_id_is_rejected" {
  command = plan

  variables {
    template_id = null
  }

  expect_failures = [var.template_id]
}

run "direct_image_without_image_id_is_rejected" {
  command = plan

  variables {
    direct_image_enabled = true
  }

  expect_failures = [var.direct_image_id]
}

run "user_data_outside_snippets_is_rejected" {
  command = plan

  variables {
    cloud_init_user_data_file_id = "local:iso/user.yaml"
  }

  expect_failures = [var.cloud_init_user_data_file_id]
}

run "vendor_data_without_storage_is_rejected" {
  command = plan

  variables {
    cloud_init_vendor_data_file_id = "snippets/guest-agent.yaml"
  }

  expect_failures = [var.cloud_init_vendor_data_file_id]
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
