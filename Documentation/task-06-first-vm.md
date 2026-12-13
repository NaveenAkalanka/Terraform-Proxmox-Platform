# Task 06 — Using the VM Module (Creating Your First VM with Terraform)

## Overview

This task uses the VM module built in Task 04 to create the first real VM in Proxmox through Terraform. The VM is created by cloning the Ubuntu 26.04 template built in Task 05.

**Stack:** `environments/dev/vms/`  
**Module:** `modules/vm/`  
**Template VMID:** 20000  
**Created VM:** dev-web-01 (VMID: 110)

---

## How It Works

```
modules/vm/                        → defines HOW a VM is built
environments/dev/vms/main.tf       → defines WHAT VM to build
terraform apply                    → Proxmox creates it
```

The environment file only specifies what differs from defaults. Everything else is handled by the module automatically.

---

## Files Created

```
environments/dev/vms/
└── main.tf    # Calls the VM module with specific values
```

---

## File Contents

### `environments/dev/vms/main.tf`

```hcl
module "dev_web_01" {
  source = "../../../modules/vm"

  vm_name     = "dev-web-01"
  template_id = 20000
}
```

Only two values are specified — everything else uses module defaults:

| Setting | Value | Source |
|---------|-------|--------|
| `vm_name` | `dev-web-01` | Specified |
| `template_id` | `20000` | Specified |
| `node_name` | `pve-node-01` | Default |
| `cpu_cores` | `2` | Default |
| `memory_mb` | `2048` | Default |
| `disk_size_gb` | `20` | Default |
| `datastore_id` | `local-lvm` | Default |
| `network_bridge` | `vmbr0` | Default |

---

## Steps

### 1. Create `main.tf`

Place inside `environments/dev/vms/` with the module call above.

### 2. Run `terraform init`

Required whenever a new module is added:

```powershell
cd environments/dev/vms
terraform init
```

### 3. Run `terraform plan`

Review what Terraform intends to create before applying:

```powershell
terraform plan
```

Always read the plan output carefully. Confirm:
- Correct VM name
- Correct template ID
- Correct node name
- Correct resource values

### 4. Run `terraform apply`

```powershell
terraform apply
```

Type `yes` when prompted. Terraform clones the template and creates the VM.

Expected output:
```
module.dev_web_01.proxmox_virtual_environment_vm.this: Creating...
module.dev_web_01.proxmox_virtual_environment_vm.this: Creation complete after 1m33s [id=110]

Apply complete! Resources: 1 added, 0 changed, 0 destroyed.
```

### 5. Commit and Push

```powershell
cd C:\src\pve-01
git add .
git commit -m "feat: create first VM using VM module"
git push origin main
```

---

## Adding More VMs

To add another VM, simply add another module block to `main.tf`:

**Minimal (uses all defaults):**
```hcl
module "dev_app_01" {
  source      = "../../../modules/vm"
  vm_name     = "dev-app-01"
  template_id = 20000
}
```

**Custom (override specific defaults):**
```hcl
module "dev_db_01" {
  source       = "../../../modules/vm"
  vm_name      = "dev-db-01"
  template_id  = 20000
  cpu_cores    = 4
  memory_mb    = 8192
  disk_size_gb = 100
  tags         = ["terraform", "dev", "database"]
}
```

Each module block = one VM. Terraform manages all of them independently.

---

## Known Issues Encountered

| Issue | Cause | Fix |
|-------|-------|-----|
| `Module not installed` error on `terraform plan` | New module added but `terraform init` not run | Run `terraform init` after adding any new module |
| `Failed to query available provider packages` | Module missing `versions.tf` with provider declaration | Add `versions.tf` to `modules/vm/` declaring `bpg/proxmox` |

---

## Key Concepts

**Why run `terraform init` again after adding a module?**
Terraform needs to register the module and verify its provider requirements. Any time you add a new module reference, `terraform init` must be run before `terraform plan`.

**Why always run `terraform plan` before `terraform apply`?**
The plan shows exactly what Terraform will do — what will be created, changed, or destroyed. Always review it before applying. This is the professional standard and protects against unintended changes.

**What is the Terraform state file?**
After `terraform apply`, Terraform saves a record of what it created in a state file (`terraform.tfstate`). This is how Terraform knows what already exists and what needs to change on the next apply. Never delete or manually edit this file.

---

## Next Task

**Task 07 — GitLab CI/CD Pipeline**
