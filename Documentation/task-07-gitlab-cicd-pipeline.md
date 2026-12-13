# Task 07 — GitLab CI/CD Pipeline

## Overview

This task sets up the GitLab CI/CD pipeline so Terraform runs automatically when code is pushed to GitLab. The state is stored in GitLab instead of locally, and the GitLab Runner inside Proxmox handles all Terraform operations.

**Runner:** gitlab-runner-01 (LXC 3000, 10.20.10.20)  
**Runner Tag:** `example-runner`  
**State Backend:** GitLab HTTP backend  
**Project ID:** 40518273

---

## How It Works

```
You push code to GitLab
        ↓
GitLab triggers pipeline
        ↓
Runner (inside home network) picks up the job
        ↓
Runner runs terraform plan/apply
        ↓
VM appears in Proxmox
```

GitLab never talks to Proxmox directly. Only the Runner does — and it can because it lives on the same local network as Proxmox.

---

## GitLab Runner Setup

### 1. Create the LXC Container

```bash
pct create 3000 local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst \
  --hostname gitlab-runner-01 \
  --cores 1 \
  --memory 1024 \
  --swap 512 \
  --rootfs local-lvm:8 \
  --net0 name=eth0,bridge=vmbr0,ip=10.20.10.20/24,gw=10.20.10.1 \
  --ostype ubuntu \
  --unprivileged 1 \
  --start 1
```

### 2. Enable Nesting

Required for systemd to work inside the container:

```bash
pct set 3000 --features nesting=1
```

### 3. Install GitLab Runner

```bash
pct exec 3000 -- bash
apt update && apt upgrade -y
apt install -y curl git
curl -L "https://packages.gitlab.com/install/repositories/runner/gitlab-runner/script.deb.sh" | bash
apt install -y gitlab-runner
```

### 4. Install Terraform

```bash
curl -LO "https://releases.hashicorp.com/terraform/1.15.3/terraform_1.15.3_linux_amd64.zip"
apt install -y unzip
unzip terraform_1.15.3_linux_amd64.zip
mv terraform /usr/bin/terraform
rm terraform_1.15.3_linux_amd64.zip
```

### 5. Register the Runner

In GitLab: **Settings → CI/CD → Runners → New project runner**

- **Tags:** `example-runner`
- **Description:** `gitlab-runner-01`

```bash
gitlab-runner register \
  --url https://gitlab.com \
  --token <REGISTRATION-TOKEN>
```

When prompted for executor: `shell`

---

## GitLab CI/CD Variables

Set these in **GitLab → Settings → CI/CD → Variables** (mark both as Masked):

| Key | Value |
|-----|-------|
| `PROXMOX_ENDPOINT` | `https://10.20.10.10:8006` |
| `PROXMOX_API_TOKEN` | `automation@pve!gitlab-ci=<TOKEN-VALUE>` |

These are passed to Terraform as `TF_VAR_proxmox_endpoint` and `TF_VAR_proxmox_api_token` in the pipeline.

---

## State Backend Setup

### `environments/dev/vms/backend.tf`

```hcl
terraform {
  backend "http" {
    address        = "https://gitlab.com/api/v4/projects/40518273/terraform/state/dev-vms"
    lock_address   = "https://gitlab.com/api/v4/projects/40518273/terraform/state/dev-vms/lock"
    unlock_address = "https://gitlab.com/api/v4/projects/40518273/terraform/state/dev-vms/lock"
    lock_method    = "POST"
    unlock_method  = "DELETE"
    retry_wait_min = 5
  }
}
```

### Initialise Backend Locally

Requires a GitLab Personal Access Token with `api` scope:

```powershell
terraform init -reconfigure `
  -backend-config="username=<GITLAB-USERNAME>" `
  -backend-config="password=<PERSONAL-ACCESS-TOKEN>"
```

---

## Pipeline File

### `.gitlab-ci.yml`

```yaml
default:
  tags:
    - example-runner

variables:
  TF_ROOT: environments/dev/vms
  TF_STATE_NAME: dev-vms
  TF_VAR_proxmox_endpoint: ${PROXMOX_ENDPOINT}
  TF_VAR_proxmox_api_token: ${PROXMOX_API_TOKEN}

stages:
  - validate
  - plan
  - apply

before_script:
  - export TF_HTTP_USERNAME="gitlab-ci-token"
  - export TF_HTTP_PASSWORD="${CI_JOB_TOKEN}"
  - cd ${TF_ROOT}
  - terraform init
      -backend-config="address=https://gitlab.com/api/v4/projects/40518273/terraform/state/${TF_STATE_NAME}"
      -backend-config="lock_address=https://gitlab.com/api/v4/projects/40518273/terraform/state/${TF_STATE_NAME}/lock"
      -backend-config="unlock_address=https://gitlab.com/api/v4/projects/40518273/terraform/state/${TF_STATE_NAME}/lock"
      -backend-config="username=gitlab-ci-token"
      -backend-config="password=${CI_JOB_TOKEN}"
      -backend-config="lock_method=POST"
      -backend-config="unlock_method=DELETE"
      -backend-config="retry_wait_min=5"

validate:
  stage: validate
  script:
    - terraform validate

plan:
  stage: plan
  script:
    - terraform plan

apply:
  stage: apply
  script:
    - terraform apply -auto-approve
  when: manual
```

---

## Pipeline Stages Explained

| Stage | Trigger | Purpose |
|-------|---------|---------|
| `validate` | Every push | Checks Terraform syntax is valid |
| `plan` | Every push | Shows what will be created/changed/destroyed |
| `apply` | Manual click | Actually creates/changes/destroys resources |

**Apply is always manual.** You review the plan output in GitLab logs first, then click the play button to apply.

---

## Known Issues Encountered

| Issue | Cause | Fix |
|-------|-------|-----|
| `No value for required variable` | Proxmox credentials not passed to Terraform | Added `TF_VAR_` prefixed variables to pipeline |
| `HTTP remote state endpoint requires auth` on apply | `plan.cache` state references can't re-authenticate with new `CI_JOB_TOKEN` | Removed `plan.cache` approach — apply now re-plans and applies directly |
| `TF_HTTP_PASSWORD` not expanding in variables section | GitLab doesn't expand predefined variables inside `variables` block | Moved `export` statements to `before_script` |
| `terraform: command not found` | `/usr/local/bin` not in PATH | Moved Terraform binary to `/usr/bin` |

---

## Notes

- The Runner uses `shell` executor — Terraform runs directly on the LXC container
- `CI_JOB_TOKEN` is provided automatically by GitLab for each job — no manual token management in CI
- The personal access token is for local development only — the pipeline uses `CI_JOB_TOKEN`
- Do not commit `terraform.tfvars` — it contains local credentials and is covered by `.gitignore`

---

## Next Task

**Task 08 — LXC Module**
