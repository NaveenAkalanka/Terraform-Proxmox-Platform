# Changelog

All notable changes to this module. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions: [Semantic Versioning](https://semver.org/).

- **MAJOR** (2.0.0): a change that breaks existing callers (renamed or removed input, a change that replaces VMs)
- **MINOR** (1.1.0): new optional feature, existing callers see no changes
- **PATCH** (1.0.1): fix, no new inputs

## [Unreleased]

## [1.2.0] - 2026-12-12

### Changed

- The VM is created directly in its environment's pool (`pool_id`), instead of joining it afterwards through a separate `proxmox_pool_membership`. Needed for pool-limited API tokens: Proxmox only lets them create machines inside their own pool.
- `pool_id` is ignored after creation (`lifecycle.ignore_changes`): changing it on an existing VM can force a rebuild.

### Upgrade notes

- Existing VMs: the plan shows `proxmox_pool_membership.this will no longer be managed by Terraform, but will not be destroyed` and no other change. Nobody leaves their pool.
- Changing a VM's environment tag no longer moves it to another pool (pool_id is ignored after creation). Move it in Proxmox by hand, or recreate it.

## [1.0.0] - 2026-11-24

First release as a standalone module (moved out of `pve-01/modules/vm` with its history).

## [1.1.0] - 2026-12-06

### Added

- Rule: clone mode (`direct_image_enabled = false`) needs `template_id`. Before, the provider failed with `clone.0.vm_id is required`.
- Rule: direct image mode needs `direct_image_id`.
- `terraform test` suite (not included in this showcase copy): `tests/modes.tftest.hcl` (12 runs: both deployment modes, cloud-init user vs user-data vs vendor-data, pool, all input rules), mock provider, run in CI on every push and tag.

### Changed

- **Requires Terraform >= 1.9.0** (was >= 1.2.0): validation rules that refer to other variables.

### Included

- VM by cloning a template, or directly from a cloud image (QCOW2 on Proxmox storage)
- Cloud-init: user, SSH keys, static IP or DHCP, optional package upgrade on first boot
- Optional cloud-init snippets: user data and vendor data (validated `<storage>:snippets/<file>`)
- Optional QEMU guest agent
- Tags: required, exactly one environment tag (`dev`, `mgmt`, `prod`, `stage`)
- Automatic pool membership: the environment tag picks the pool
- Outputs: VM ID, name, node
