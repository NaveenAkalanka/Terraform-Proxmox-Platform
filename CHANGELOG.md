# Changelog

All notable changes to this module. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions: [Semantic Versioning](https://semver.org/).

- **MAJOR** (2.0.0): a change that breaks existing callers (renamed or removed input, a change that replaces containers)
- **MINOR** (1.1.0): new optional feature, existing callers see no changes
- **PATCH** (1.0.1): fix, no new inputs

## [Unreleased]

## [1.2.1] - 2026-12-12

### Fixed

- Test file formatting only (no change to what callers download). 1.2.0 was tagged but never published: its pipeline stopped at the `fmt` check. Use 1.2.1.

## [1.2.0] - 2026-12-12

### Changed

- The container is created directly in its environment's pool (`pool_id`), instead of joining it afterwards through a separate `proxmox_pool_membership`. Needed for pool-limited API tokens: Proxmox only lets them create machines inside their own pool.
- `pool_id` is ignored after creation (`lifecycle.ignore_changes`): changing it on an existing container can force a rebuild.
- Requires Terraform >= 1.9.0 (was 1.2.0): `removed` blocks inside a module.

### Upgrade notes

- Existing containers: the plan shows `proxmox_pool_membership.this will no longer be managed by Terraform, but will not be destroyed` and no other change. Nobody leaves their pool.
- Changing a container's environment tag no longer moves it to another pool (pool_id is ignored after creation). Move it in Proxmox by hand, or recreate it.

## [1.1.0] - 2026-11-22

### Added

- Output `environment`: the container's environment tag, which is also its pool name

### Included

- LXC container from a template, static IP or DHCP, gateway calculated as the network's `.1` unless set
- Input validation: hostname, node, container ID, IP, gateway, sizes, exactly one environment tag (`dev`, `mgmt`, `prod`, `stage`)
- Automatic pool membership: the environment tag picks the pool
- Optional Proxmox `protection` against deletion
- Optional device passthrough (applied at creation only)
- Optional guest firewall: `firewall_enabled`, `security_groups`; rules before switch-on, `radv` off, precondition against lockout
- Outputs: container ID, hostname, IP, gateway

## [1.1.1] - 2026-12-06

### Fixed

- `container_id = null` (auto-assign) failed at plan with "Invalid template interpolation value": the validation message tried to print a null. Found by the new tests.

### Added (repo only, no change for callers)

- `terraform test` suite (not included in this showcase copy): `tests/validation.tftest.hcl` (16 runs), `tests/behaviour.tftest.hcl` (9 runs), mock provider, run in CI on every push and tag
