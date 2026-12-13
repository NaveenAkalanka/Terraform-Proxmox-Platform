# Task 09 — Staging and Production Environments

## Overview

This task sets up staging and production environments with branch-based pipeline restrictions. Each environment is isolated with its own state file, pipeline jobs, and Git branch. Changes flow from dev → staging → prod through Git merges.

**Branches:**
- `main` → dev environment
- `staging` → staging environment
- `prod` → prod environment

---

## Why Separate Environments

| Environment | Purpose |
|-------------|---------|
| Dev | Experiment, test new configs, break things safely |
| Staging | Final check before prod — same config, separate instance |
| Prod | Real infrastructure you depend on |

**The key rule:** Nothing goes to prod without going through dev and staging first.

---

## How the Flow Works

```
Write Terraform code on main (dev)
        ↓
Push to main → dev pipeline runs
        ↓
Test in dev — looks good
        ↓
Merge main into staging
        ↓
Push staging → staging pipeline runs
        ↓
Test in staging — looks good
        ↓
Merge staging into prod
        ↓
Push prod → prod pipeline runs
```

---

## Important Concepts

**Terraform manages infrastructure, not data.**
When you merge code to staging, Terraform creates a fresh instance in staging — not a copy of the dev instance. Each environment has its own independent resources.

**Updating existing resources:**
You never need to destroy and recreate just to change RAM or storage. Update the values in the `.tf` file and Terraform updates the existing resource in-place. Always read the plan output — `~ update in-place` is safe, `- destroy + create` means recreation.

---

## File System Changes Made

### Removed Unused Folders

Template folders were removed because templates are managed manually in Proxmox, not through Terraform:

```
environments/dev/templates/      ← removed
environments/staging/templates/  ← removed
environments/prod/templates/     ← removed
modules/template/                ← removed
```

### Base Config File Naming Convention

Base config files (backend, provider, versions) are prefixed with underscore to visually separate them from instance files:

```
environments/dev/vms/
├── _backend.tf      ← underscore = base config, don't touch day to day
├── _provider.tf     ← underscore = base config, don't touch day to day
├── _versions.tf     ← underscore = base config, don't touch day to day
└── dev-web-01.tf    ← instance file

environments/dev/lxc/
├── _backend.tf
├── _provider.tf
├── _versions.tf
└── dev-nginx-01.tf
```

Terraform reads all `.tf` files regardless of name — the underscore is purely a visual convention.

### Staging and Prod Stack Files

Each environment stack needs three base files. The only difference between environments is the state name in `_backend.tf`.

**State names per stack:**

| Stack | State Name |
|-------|-----------|
| `environments/dev/vms` | `dev-vms` |
| `environments/dev/lxc` | `dev-lxc` |
| `environments/staging/vms` | `staging-vms` |
| `environments/staging/lxc` | `staging-lxc` |
| `environments/prod/vms` | `prod-vms` |
| `environments/prod/lxc` | `prod-lxc` |

---

## Final Folder Structure

```
pve-01/
├── .gitignore
├── .gitlab-ci.yml
├── README.md
├── environments/
│   ├── dev/
│   │   ├── vms/
│   │   │   ├── _backend.tf
│   │   │   ├── _provider.tf
│   │   │   ├── _versions.tf
│   │   │   └── dev-web-01.tf
│   │   └── lxc/
│   │       ├── _backend.tf
│   │       ├── _provider.tf
│   │       ├── _versions.tf
│   │       └── dev-nginx-01.tf
│   ├── staging/
│   │   ├── vms/
│   │   │   ├── _backend.tf
│   │   │   ├── _provider.tf
│   │   │   └── _versions.tf
│   │   └── lxc/
│   │       ├── _backend.tf
│   │       ├── _provider.tf
│   │       └── _versions.tf
│   └── prod/
│       ├── vms/
│       │   ├── _backend.tf
│       │   ├── _provider.tf
│       │   └── _versions.tf
│       └── lxc/
│           ├── _backend.tf
│           ├── _provider.tf
│           └── _versions.tf
└── modules/
    ├── vm/
    │   ├── main.tf
    │   ├── variables.tf
    │   ├── outputs.tf
    │   └── versions.tf
    └── lxc/
        ├── main.tf
        ├── variables.tf
        ├── outputs.tf
        └── versions.tf
```

---

## Branch Setup

```bash
# Create and push staging branch
git checkout -b staging
git push origin staging

# Create and push prod branch
git checkout -b prod
git push origin prod

# Switch back to main
git checkout main
```

## Merging Between Environments

```powershell
# Promote dev to staging
git checkout staging
git merge main
git push origin staging

# Promote staging to prod
git checkout prod
git merge staging
git push origin prod

# Always switch back to main after merging
git checkout main
```

---

## Updated Pipeline

The `.gitlab-ci.yml` now has separate jobs per environment, each restricted to its branch using `only`:

```yaml
# Dev jobs — only run on main branch
validate-dev-vms:
  only:
    - main

# Staging jobs — only run on staging branch
validate-staging-vms:
  only:
    - staging

# Prod jobs — only run on prod branch
validate-prod-vms:
  only:
    - prod
```

**Result:**
- Push to `main` → only dev jobs run
- Push to `staging` → only staging jobs run
- Push to `prod` → only prod jobs run

---

## Module Strategy

| Module | Use Case |
|--------|---------|
| `modules/vm/` | All standard Linux VMs — change `template_id` per OS |
| `modules/lxc/` | All LXC containers — change `template_file_id` per OS |

Both modules support full customisation per instance — CPU, RAM, disk, network, tags, features. Unspecified values use sensible defaults.

If a specific instance needs a setting not in the module, either:
- Add it to the module (if other instances might need it too)
- Write a direct resource block for that instance

---

## Known Issues Encountered

| Issue | Cause | Fix |
|-------|-------|-----|
| Staging/prod jobs showing on main pipeline | Missing `only` restriction | Added `only: - <branch>` to each job |
| Nesting update failing on existing container | Proxmox restricts feature flag changes on running containers | Destroy and recreate container with nesting set at creation time |

---

## Next Steps

- Add instance files to staging and prod as configs are proven in dev
- Consider adding Ansible for inside-container configuration management
- Consider Terragrunt for DRY provider/backend config across stacks
