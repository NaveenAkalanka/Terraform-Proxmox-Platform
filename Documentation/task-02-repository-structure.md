# Task 02 — GitLab Repository Structure

## Overview

Before writing any Terraform code, the repository needs a proper folder structure. This task sets up the skeleton that all future infrastructure code will live in. No Terraform code is written in this step.

**Repository:** https://gitlab.com/example-org/pve-01  
**Local Folder:** pve-01  
**Proxmox Node Name:** pve-node-01

---

## Folder Structure

```
pve-01/
├── .gitignore
├── environments/
│   ├── dev/
│   │   ├── vms/
│   │   ├── lxc/
│   │   └── templates/
│   ├── staging/
│   │   ├── vms/
│   │   ├── lxc/
│   │   └── templates/
│   └── prod/
│       ├── vms/
│       ├── lxc/
│       └── templates/
└── modules/
    ├── vm/
    ├── lxc/
    └── template/
```

### Why This Structure

| Folder | Purpose |
|--------|---------|
| `environments/` | Holds all environment-specific Terraform configurations. Each environment has its own independent state file. |
| `environments/dev/` | Development environment — where you test changes first |
| `environments/staging/` | Pre-production environment — mirrors prod before final apply |
| `environments/prod/` | Production environment — stable, applied carefully |
| `environments/<env>/vms/` | Terraform stack for managing Virtual Machines in that environment |
| `environments/<env>/lxc/` | Terraform stack for managing LXC containers in that environment |
| `environments/<env>/templates/` | Terraform stack for managing VM templates in that environment |
| `modules/` | Reusable Terraform building blocks shared across all environments |
| `modules/vm/` | Reusable VM module — defines how a VM is created |
| `modules/lxc/` | Reusable LXC module — defines how a container is created |
| `modules/template/` | Reusable template module — defines how templates are managed |

### Key Design Decisions

**Why `environments/` wrapper?**  
Keeps the root clean. At the top level you immediately see `environments/`, `modules/`, and pipeline/config files — each with a clear purpose. As the repo grows with `docs/`, `scripts/`, or `shared/` folders, nothing gets mixed up.

**Why separate stacks per resource type?**  
Each folder (`vms/`, `lxc/`, `templates/`) is an independent Terraform stack with its own state file. This means:
- A failed apply on VMs won't affect LXCs
- You can apply templates first, then VMs that depend on them
- Faster `terraform plan` — only reads the relevant state

**Why modules?**  
Modules contain the actual logic for creating resources. Environments just supply values (names, IPs, sizes). This follows the DRY principle — you define how a VM is built once in `modules/vm/`, then reuse it across dev, staging, and prod by passing different variables.

---

## Steps

### 1. Clone the Repository Into Existing Folder

```bash
git clone https://gitlab.com/example-org/pve-01.git .
```

The `.` clones directly into the current directory without creating a subfolder.

### 2. Create the Folder Structure

```bash
mkdir -p modules/vm
mkdir -p modules/lxc
mkdir -p modules/template
mkdir -p environments/dev/vms
mkdir -p environments/dev/lxc
mkdir -p environments/dev/templates
mkdir -p environments/staging/vms
mkdir -p environments/staging/lxc
mkdir -p environments/staging/templates
mkdir -p environments/prod/vms
mkdir -p environments/prod/lxc
mkdir -p environments/prod/templates
```

### 3. Add `.gitkeep` Placeholders

Git does not track empty folders. A `.gitkeep` file is an empty placeholder so the folder is included in the repository.

**Windows (PowerShell):**
```powershell
$folders = @(
  "modules/vm", "modules/lxc", "modules/template",
  "environments/dev/vms", "environments/dev/lxc", "environments/dev/templates",
  "environments/staging/vms", "environments/staging/lxc", "environments/staging/templates",
  "environments/prod/vms", "environments/prod/lxc", "environments/prod/templates"
)
foreach ($f in $folders) { New-Item -ItemType File -Path "$f/.gitkeep" -Force }
```

**Linux/macOS:**
```bash
find . -type d -empty -not -path "./.git/*" -exec touch {}/.gitkeep \;
```

### 4. Add the `.gitignore`

Created at the repo root. Prevents sensitive and auto-generated Terraform files from being committed.

```gitignore
# Terraform state files — never commit these
*.tfstate
*.tfstate.backup
*.tfstate.lock.info

# Terraform working directories
**/.terraform/
**/.terraform.lock.hcl

# Plan files — contain sensitive data
*.tfplan
*.cache

# Variable files with secrets
*.tfvars
!*.example.tfvars

# OS files
.DS_Store
Thumbs.db

# Editor files
.vscode/
.idea/
```

### 5. Commit and Push

```bash
git add .
git commit -m "chore: initialize repository structure"
git push origin main
```

#### What Each Command Does

| Command | What It Does |
|---------|-------------|
| `git add .` | Stages all changes in the current folder. Tells git "include these in the next commit". The `.` means everything. |
| `git commit -m "..."` | Saves a permanent snapshot of staged changes to local git history. The `-m` flag sets the commit message. |
| `git push origin main` | Sends local commits to GitLab. `origin` = the GitLab remote, `main` = the branch name. |

#### Commit Message Convention

The `chore:` prefix follows the **Conventional Commits** standard used by professional teams:

| Prefix | Used For |
|--------|---------|
| `feat:` | A new feature or resource |
| `fix:` | A bug fix |
| `chore:` | Housekeeping (structure, config, no logic changes) |
| `docs:` | Documentation only |
| `refactor:` | Code restructure without behaviour change |

---

## Known Issues Encountered

| Issue | Cause | Fix |
|-------|-------|-----|
| `FIND: Invalid switch` when running `find` command | `find` is a Linux command, not available in Windows PowerShell | Used PowerShell `Get-ChildItem` equivalent instead |

---

## Next Task

**Task 03 — Terraform Provider Configuration**
