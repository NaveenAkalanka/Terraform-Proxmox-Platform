# terraform-proxmox-lxc

Terraform module: one LXC container on Proxmox VE, with input validation, pool membership picked by the environment tag, and an optional guest firewall.

> **Sanitized showcase copy. Not connected to real infrastructure.** Names, addresses, IDs and registry paths are fictional.

| | |
|---|---|
| Registry address | `gitlab.com/example-org/lxc/proxmox` |
| Latest release | `1.2.1` |
| Terraform | `>= 1.9.0` |
| Provider | [bpg/proxmox](https://registry.terraform.io/providers/bpg/proxmox/latest) `>= 0.115.0, < 1.0.0` (the caller's lock file pins the exact version) |

## What it creates

| Resource | When |
|---|---|
| `proxmox_virtual_environment_container.this` | always; created directly in the pool named by its environment tag (`pool_id`, ignored after creation) |
| `proxmox_virtual_environment_firewall_rules.this` | `firewall_enabled = true`: one rule per entry in `security_groups` |
| `proxmox_virtual_environment_firewall_options.this` | `firewall_enabled = true`: guest firewall on, `policy_in DROP`, MAC filter on, IPv6 router advertisements off. Created after the rules and removed before them, so a container is never "on with no rules". |

A `removed` block forgets the old `proxmox_pool_membership` from versions before 1.2.0 without touching the pool.

## Usage

```hcl
module "web-01" {
  source  = "gitlab.com/example-org/lxc/proxmox"
  version = "1.2.1" # pin exactly; bump per environment

  hostname     = "Web-01"
  container_id = 160
  tags         = ["dev"] # exactly one of dev, mgmt, prod, stage; picks the pool
  ip_address   = "10.20.30.120/24" # gateway defaults to .1 of this network

  password = var.lxc_password
  ssh_keys = ["ssh-ed25519 AAAA... user@host"]

  # optional guest firewall (the groups must already exist at datacenter level)
  firewall_enabled = true
  security_groups  = ["base"]
}
```

Many identical containers: call the module with `for_each` over a map (see `environments/dev/lxc/dev-workers.tf` in `pve-01`).

## Requirements

- Pools named after the environment tags exist (`dev`, `mgmt`, `prod`, `stage`)
- The LXC template exists on the node (default `local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst`)
- Security groups listed in `security_groups` exist before a container joins them
- A Proxmox API token allowed to create containers in the target pool (see the `pve-01` docs, Task 01 and Task 27)

## Inputs and outputs

### Inputs

| Name | Type | Default | Description |
|---|---|---|---|
| `hostname` | `string` | **required** | Hostname of the container (validated) |
| `node_name` | `string` | `"pve-node-01"` | Proxmox node name (validated) |
| `container_id` | `number` | `null` | Container ID. Leave null to auto-assign (validated) |
| `template_file_id` | `string` | `"local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"` | LXC template to use |
| `cpu_cores` | `number` | `1` | Number of CPU cores (validated) |
| `memory_mb` | `number` | `512` | Memory in MB (validated) |
| `swap_mb` | `number` | `512` | Swap in MB |
| `disk_size_gb` | `number` | `8` | Disk size in GB (validated) |
| `datastore_id` | `string` | `"local-lvm"` | Proxmox storage ID |
| `network_bridge` | `string` | `"vmbr0"` | Network bridge |
| `ip_address` | `string` | `"dhcp"` | IP address with CIDR. Use 'dhcp' for DHCP (validated) |
| `gateway` | `string` | `null` | Network gateway. Not needed for DHCP (validated) |
| `password` | `string` | `null` | Root password for the container (sensitive) |
| `ssh_keys` | `list(string)` | `[]` | SSH public keys |
| `on_boot` | `bool` | `true` | Start container automatically on host boot |
| `unprivileged` | `bool` | `true` | Run as unprivileged container |
| `nesting` | `bool` | `false` | Enable nesting (required for Docker inside LXC) |
| `firewall` | `bool` | `true` | Enable firewall on network interface |
| `os_type` | `string` | `"ubuntu"` | OS type |
| `tags` | `list(string)` | **required** | Tags to apply to the container (validated) |
| `description` | `string` | `"Managed by Terraform"` | Container description |
| `device_passthrough` | `list(object({` | `[]` | Devices to pass through to the container |
| `protection` | `bool` | `false` | Proxmox protection: blocks deletion of this container from any tool (Terraform, UI, CLI) |
| `firewall_enabled` | `bool` | `false` | Turn on the container's own firewall (switch #2). Incoming traffic is DROPPED unless a security group allows it. |
| `security_groups` | `list(string)` | `[]` | Datacenter security groups this container joins, e.g. ["base"]. Owned by the mgmt/firewall stack. (validated) |

### Outputs

| Name | Description |
|---|---|
| `container_id` | The ID of the created container |
| `hostname` | The hostname of the container |
| `node_name` | The Proxmox node the container is on |
| `ip_address` | Configured IPv4 address with prefix, or "dhcp" |
| `gateway` | Gateway the container uses: calculated from the IP unless set explicitly. null for DHCP. |
| `environment` | Environment tag of the container (dev, mgmt, prod, stage). It also names the pool the container is in. |

## CI

`.gitlab-ci.yml` runs on every push and tag (shell runner, no Proxmox access, no secrets):

| Stage | Jobs |
|---|---|
| `check` | `fmt` (`terraform fmt -check -recursive`), `validate`, `test` (`terraform test`), `tflint` (preset `all`), `gitleaks` (full history) |
| `publish` | only on `vX.Y.Z` tags, only if every check passed: packages `*.tf`, `README.md`, `CHANGELOG.md` and uploads them to the GitLab Terraform module registry with `CI_JOB_TOKEN` |

The tests in `tests/` use a mock provider and fake values: plan only, nothing is created. They were written for this showcase copy and replace the private repo's own suite.

On GitHub, `.github/workflows/ci-module-lxc.yml` runs the same checks on every push and pull request to this branch. It never publishes.

## Versioning

Releases are Git tags `vMAJOR.MINOR.PATCH` ([SemVer](https://semver.org/)); see `CHANGELOG.md`. Callers pin an **exact** version and upgrade one environment at a time (dev → staging → mgmt/prod). A published version is never moved or deleted: problems are fixed forward with a new release.
