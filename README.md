# Terraform Proxmox Platform

[![main CI](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/actions/workflows/ci-platform.yml/badge.svg?branch=main)](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/actions/workflows/ci-platform.yml?query=branch%3Amain)
[![module-vm CI](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/actions/workflows/ci-module-vm.yml/badge.svg?branch=module-vm)](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/actions/workflows/ci-module-vm.yml?query=branch%3Amodule-vm)
[![module-lxc CI](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/actions/workflows/ci-module-lxc.yml/badge.svg?branch=module-lxc)](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/actions/workflows/ci-module-lxc.yml?query=branch%3Amodule-lxc)
[![live-preview CI](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/actions/workflows/ci-live-preview.yml/badge.svg?branch=live-preview)](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/actions/workflows/ci-live-preview.yml?query=branch%3Alive-preview)
[![Terraform 1.17.3](https://img.shields.io/badge/Terraform-1.17.3-844FBA?logo=terraform&logoColor=white)](https://developer.hashicorp.com/terraform)
[![bpg/proxmox ~> 0.106](https://img.shields.io/badge/bpg%2Fproxmox-~%3E%200.106-E57000?logo=proxmox&logoColor=white)](https://registry.terraform.io/providers/bpg/proxmox/latest)

Enterprise-style Infrastructure as Code for a Proxmox VE homelab, run like production: versioned modules, a gated CI/CD pipeline, remote state and a manual approval before anything changes.

> **Sanitized showcase.** Every IP address, hostname, ID and secret in this repository has been replaced with a fake value, and security-sensitive documentation (credentials, access, backups and recovery) has been removed. The real platform runs privately. Nothing here connects to real infrastructure.

![pve-01 architecture](assets/pve-01-architecture.png)

[Open the full-size architecture diagram](assets/pve-01-architecture.png)

## How this repo is organized

Each branch mirrors a separate private repository. The `main` branch holds the pve-01 platform itself; its own guide is [PLATFORM.md](PLATFORM.md).

| Branch | What it holds | Link |
|---|---|---|
| `main` | The pve-01 infrastructure repo: environments (dev, staging, prod, mgmt), the GitLab CI pipeline, task write-ups, runbooks and templates. Start with [PLATFORM.md](PLATFORM.md) | [main](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/tree/main) |
| `module-vm` | Reusable Terraform module for Proxmox VMs (template clone, clone with cloud-init, direct cloud image) | [module-vm](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/tree/module-vm) |
| `module-lxc` | Reusable Terraform module for Proxmox LXC containers, with optional guest firewall | [module-lxc](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/tree/module-lxc) |
| `live-preview` | A static web app that shows the Terraform code next to the Proxmox infrastructure it builds | [live-preview](https://github.com/NaveenAkalanka/Terraform-Proxmox-Platform/tree/live-preview) |

## Live preview

See the code and the infrastructure side by side, browse the CI pipeline and replay a `terraform apply`: **[terraform-proxmox-platform.netlify.app](https://terraform-proxmox-platform.netlify.app/)**

## What it demonstrates

The platform was built in five phases.

1. **Foundation:** a single Proxmox node managed by Terraform, with environments as folders and one state per stack.
2. **Automation:** a GitLab CI/CD pipeline on a self-hosted runner, with state stored in the GitLab HTTP backend.
3. **Terraform depth:** `for_each` over maps, module defaults, imports of existing machines, data lookups and every VM build mode.
4. **Engineering discipline:** versioned modules in a private registry, exact version pins, `terraform test`, tflint and gitleaks gates.
5. **Operations and security:** least-privilege API tokens per environment, pool-scoped permissions, Proxmox firewall as code and written runbooks.

## How a change ships

1. **Write** the change on a branch, such as a new container file in `environments/dev/lxc/`.
2. **Push** it to GitLab.
3. **Gate:** `terraform fmt`, tflint and gitleaks must pass before anything else runs.
4. **Plan:** CI runs `terraform plan` for each affected stack and saves the plan as an artifact.
5. **Manual apply:** a person reads the plan and presses Run. Applies never run on their own.
6. **Promote via MR:** the same module version moves from dev to staging to prod through merge requests, one environment at a time.

## Tech stack

- Terraform
- [bpg/proxmox](https://registry.terraform.io/providers/bpg/proxmox/latest) provider
- GitLab CI/CD with a self-hosted runner
- GitHub Actions for the checks on this public copy
- GitLab HTTP state backend
- GitLab Terraform module registry
- `terraform test` with a mock provider (tests are on the module branches)
- tflint
- gitleaks

## Lessons learned

- **`count` versus `for_each`:** removing one machine from the middle of a `count` list shifts every index after it, and in a lab that destroyed the wrong container. Named things now use `for_each` over a map, so removing an entry touches only that entry.
- **A plan job that never planned:** a copy-paste mistake left the plan jobs running `terraform validate`. The pipeline stayed green while showing no diff at all, so a green job is not proof it did what its name says.
- **Dropping a scanner that checked nothing:** a general IaC security scanner reported zero findings on every stack because it has almost no Proxmox rules, while real settings like `insecure = true` went unnoticed. A gate that always passes gives false comfort, so it stayed out of CI.

## Author

Naveen Akalanka · [LinkedIn](https://www.linkedin.com/in/naveen-akalanka)
