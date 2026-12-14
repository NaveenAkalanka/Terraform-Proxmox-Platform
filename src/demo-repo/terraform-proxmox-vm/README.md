# terraform-proxmox-vm

Terraform module: one VM on Proxmox VE, cloned from a template or built straight from a cloud image, optionally configured by cloud-init, with pool membership picked by the environment tag.

> **Sanitized showcase copy. Not connected to real infrastructure.** Names, addresses, IDs and registry paths are fictional.

| | |
|---|---|
| Registry address | `gitlab.com/example-org/vm/proxmox` |
| Latest release | `1.2.0` |
| Terraform | `>= 1.9.0` |
| Provider | [bpg/proxmox](https://registry.terraform.io/providers/bpg/proxmox/latest) `>= 0.115.0, < 1.0.0` (the caller's lock file pins the exact version) |

## Build modes

| Mode | Set | Example in `pve-01` |
|---|---|---|
| Template clone | `template_id` | `environments/dev/vms/Dev-Clone-01.tf` |
| Template clone + cloud-init | `template_id`, `cloud_init_enabled = true` | `environments/dev/vms/Dev-Alpine-CI-01.tf` |
| Direct cloud image + cloud-init | `direct_image_enabled = true`, `direct_image_id` | `environments/dev/vms/Dev-Debian-01.tf` |
| + vendor-data snippet | `cloud_init_vendor_data_file_id`: added on top of Proxmox's user, key and IP | `environments/dev/vms/Dev-Ubuntu-Agent-01.tf` |
| + user-data snippet | `cloud_init_user_data_file_id`: replaces Proxmox's user section, so the snippet must create the user | `environments/mgmt/vms/Mgmt-Tools-01.tf` |

Changing the image, the template or a snippet on an existing VM replaces it: snippets are recipes for new VMs.

## Usage (cloud image + guest agent snippet)

```hcl
module "app-01" {
  source  = "gitlab.com/example-org/vm/proxmox"
  version = "1.2.0" # pin exactly; bump per environment

  vm_name = "App-01"
  vm_id   = 8001

  direct_image_enabled = true
  direct_image_id      = "local:import/debian-13-generic-amd64-20261026-2643.qcow2"

  cpu_cores    = 1
  memory_mb    = 1024
  disk_size_gb = 4 # >= the image's virtual size: Proxmox can't shrink disks

  cloud_init_enabled             = true
  cloud_init_user                = "debian"
  cloud_init_ssh_keys            = ["ssh-ed25519 AAAA... user@host"]
  cloud_init_vendor_data_file_id = "local:snippets/guest-agent.yaml"
  cloud_init_ipv4_address        = "10.20.30.140/24"
  cloud_init_ipv4_gateway        = "10.20.30.1"

  agent_enabled = true
  tags          = ["dev"] # exactly one of dev, mgmt, prod, stage; picks the pool
}
```

## Requirements

- Pools named after the environment tags exist (`dev`, `mgmt`, `prod`, `stage`)
- Templates, images and snippets referenced by ID exist on Proxmox storage (in `pve-01` they are managed by `environments/mgmt/vms`)
- A Proxmox API token allowed to create VMs in the target pool and to clone the template (see the `pve-01` docs, Task 01, Task 18 and Task 27)

## Inputs and outputs

### Inputs

| Name | Type | Default | Description |
|---|---|---|---|
| `vm_name` | `string` | **required** | Name of the VM |
| `node_name` | `string` | `"pve-node-01"` | Proxmox node name |
| `vm_id` | `number` | **required** | Proxmox VM ID |
| `template_id` | `number` | `null` | VMID of the Proxmox template to clone from. Required unless direct_image_enabled = true. (validated) |
| `cpu_type` | `string` | `"x86-64-v2-AES"` | Proxmox CPU type |
| `cpu_cores` | `number` | `2` | Number of CPU cores |
| `memory_mb` | `number` | `2048` | Memory in MB |
| `disk_size_gb` | `number` | `20` | Disk size in GB |
| `datastore_id` | `string` | `"local-lvm"` | Proxmox storage ID |
| `network_bridge` | `string` | `"vmbr0"` | Network bridge |
| `firewall` | `bool` | `true` | Enable firewall on network device |
| `on_boot` | `bool` | `true` | Start VM automatically on host boot |
| `agent_enabled` | `bool` | `false` | Enable QEMU guest agent |
| `os_type` | `string` | `"l26"` | OS type (l26 for Linux, win11 for Windows etc) |
| `description` | `string` | `"Managed by Terraform"` | VM description |
| `cloud_init_enabled` | `bool` | `false` | Enable Proxmox cloud-init configuration |
| `cloud_init_user` | `string` | `null` | Cloud-init username |
| `cloud_init_password` | `string` | `null` | Cloud-init password (sensitive) |
| `cloud_init_ssh_keys` | `list(string)` | `[]` | SSH public keys added by cloud-init |
| `cloud_init_ipv4_address` | `string` | `"dhcp"` | IPv4 address in CIDR notation or dhcp |
| `cloud_init_ipv4_gateway` | `string` | `null` | IPv4 gateway. Leave null when using DHCP |
| `direct_image_enabled` | `bool` | `false` | Create VM directly from an existing Proxmox cloud image instead of cloning a template |
| `direct_image_id` | `string` | `null` | Existing Proxmox import image ID, for example local:import/alpine.qcow2. Required when direct_image_enabled = true. (validated) |
| `cloud_init_upgrade` | `bool` | `true` | Enable provider-managed cloud-init package upgrade |
| `cloud_init_user_data_file_id` | `string` | `null` | Custom cloud-init user data snippet, e.g. local:snippets/debian-guest-agent.yaml. When set, cloud_init_user / password / ssh_keys are NOT used: the snippet must create the user. (validated) |
| `cloud_init_vendor_data_file_id` | `string` | `null` | Cloud-init vendor data snippet (e.g. local:snippets/guest-agent.yaml). Added ON TOP of Proxmox's generated user/keys/hostname, so keep using cloud_init_user and cloud_init_ssh_keys. (validated) |
| `tags` | `list(string)` | **required** | VM tags. Must include exactly one environment tag (dev, mgmt, prod, stage); it also picks the VM's pool. (validated) |

### Outputs

| Name | Description |
|---|---|
| `vm_id` | The ID of the created VM |
| `vm_name` | The name of the created VM |
| `node_name` | The Proxmox node the VM is on |

## CI

`.gitlab-ci.yml` runs on every push and tag (shell runner, no Proxmox access, no secrets):

| Stage | Jobs |
|---|---|
| `check` | `fmt` (`terraform fmt -check -recursive`), `validate`, `test` (`terraform test`), `tflint` (preset `all`), `gitleaks` (full history) |
| `publish` | only on `vX.Y.Z` tags, only if every check passed: packages `*.tf`, `README.md`, `CHANGELOG.md` and uploads them to the GitLab Terraform module registry with `CI_JOB_TOKEN` |

The tests in `tests/` use a mock provider and fake values: plan only, nothing is created. They were written for this showcase copy and replace the private repo's own suite.

On GitHub, `.github/workflows/ci-module-vm.yml` runs the same checks on every push and pull request to this branch. It never publishes.

## Versioning

Releases are Git tags `vMAJOR.MINOR.PATCH` ([SemVer](https://semver.org/)); see `CHANGELOG.md`. Callers pin an **exact** version and upgrade one environment at a time (dev → staging → mgmt/prod). A published version is never moved or deleted: problems are fixed forward with a new release.
