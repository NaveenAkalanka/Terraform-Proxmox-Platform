# Terraform — Windows Setup Guide

## Overview

This guide sets up Terraform on a Windows machine so you can run `validate`, `plan`,
and `plan` locally against the same GitLab state the pipeline uses.

**Use cases:**
- Validate syntax without pushing to GitLab
- Run `terraform plan` to preview changes before committing
- Use `terraform console` to test expressions interactively

---

## Step 1 — Install Terraform

1. Go to https://developer.hashicorp.com/terraform/install
2. Under **Windows**, download the **AMD64** zip file
3. Extract the zip — you get a single `terraform.exe` file
4. Create a permanent folder for it:

```
C:\tools\terraform\
```

5. Move `terraform.exe` into that folder

---

## Step 2 — Add Terraform to PATH

1. Press `Win + S` and search **"Edit the system environment variables"**
2. Click **Environment Variables**
3. Under **System variables**, find `Path` and click **Edit**
4. Click **New** and add:

```
C:\tools\terraform
```

5. Click OK on all dialogs

---

## Step 3 — Verify the Install

Open a **new** PowerShell window (important — existing windows won't see the new PATH):

```powershell
terraform version
```

Expected output:

```
Terraform v1.x.x
on windows_amd64
```

---

## Step 4 — Create the `.env` File

The `.env` file holds your credentials for local runs. It is already in `.gitignore`
so it will never be committed.

Create a file called `.env` at the repo root (`C:\src\pve-01\.env`):

```
TF_HTTP_USERNAME=<your-gitlab-username>
TF_HTTP_PASSWORD=<your-gitlab-personal-access-token>
TF_VAR_proxmox_endpoint=https://<proxmox-host>:8006
TF_VAR_proxmox_api_token=<token-id>=<token-value>
TF_VAR_lxc_password=<your-lxc-password>
```

> See `.env.example` at the repo root. If any value leaks, revoke and rotate it
> immediately.

### Getting a GitLab Personal Access Token

1. GitLab → top-right avatar → **Edit profile**
2. Left sidebar → **Access Tokens**
3. Click **Add new token**
4. Give it a clear name, the smallest scope that can read and lock state, and a short expiry
5. Copy the token: it is shown once only

---

## Step 5 — Create `load-env.ps1`

Create this file at the repo root. It loads `.env` into your PowerShell session:

```powershell
# Loads variables from .env into the current PowerShell session
Get-Content "$PSScriptRoot\.env" | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#')) {
        $name, $value = $line -split '=', 2
        Set-Item -Path "Env:$($name.Trim())" -Value $value.Trim()
    }
}
Write-Host "Loaded .env"
```

Commit this file — it contains no secrets:

```powershell
git add load-env.ps1
git commit -m "chore: add local env loader script"
git push origin main
```

---

## Step 6 — Allow Local Scripts (Once Per PC)

PowerShell blocks local scripts by default. Run this once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

---

## Step 7 — Verify `.env` is Ignored

Before writing any secrets into `.env`, confirm it is gitignored:

```powershell
git check-ignore -v .env
```

This must print a line. If it prints nothing, add `*.env` or `.env` to `.gitignore`
first and commit that change before adding any secrets.

---

## Daily Usage

**At the start of every terminal session, load your credentials:**

```powershell
cd "C:\src\pve-01"
.\load-env.ps1
```

Verify it worked:

```powershell
Get-ChildItem Env: | Where-Object Name -like 'TF_*' | Select-Object Name
```

---

## Common Commands

### Validate syntax only (no credentials needed)

```powershell
cd "C:\src\pve-01\environments\dev\lxc"
terraform init -backend=false
terraform validate
```

### Plan against real state

```powershell
cd "C:\src\pve-01\environments\dev\lxc"

terraform init -reconfigure `
  -backend-config="username=$env:TF_HTTP_USERNAME" `
  -backend-config="password=$env:TF_HTTP_PASSWORD" `
  -backend-config="address=https://gitlab.com/api/v4/projects/40518273/terraform/state/dev-lxc" `
  -backend-config="lock_address=https://gitlab.com/api/v4/projects/40518273/terraform/state/dev-lxc/lock" `
  -backend-config="unlock_address=https://gitlab.com/api/v4/projects/40518273/terraform/state/dev-lxc/lock" `
  -backend-config="lock_method=POST" `
  -backend-config="unlock_method=DELETE" `
  -backend-config="retry_wait_min=5"

terraform plan
```

Replace `dev-lxc` with the correct state name for the stack you are working in:

| Stack | State name |
|-------|-----------|
| `environments/dev/vms` | `dev-vms` |
| `environments/dev/lxc` | `dev-lxc` |
| `environments/staging/vms` | `staging-vms` |
| `environments/staging/lxc` | `staging-lxc` |
| `environments/prod/vms` | `prod-vms` |
| `environments/prod/lxc` | `prod-lxc` |

### Other useful commands

```powershell
terraform state list                          # list all managed resources
terraform state show <address>               # inspect one resource in state
terraform state pull                         # dump the full state as JSON
terraform console                            # interactive expression tester
```

---

## Important Rules

| Rule | Why |
|------|-----|
| Always `.\load-env.ps1` at the start of every session | Credentials live only in the current terminal session |
| Always `git pull` before a local plan or apply | Prevents applying old code and reverting the pipeline's last change |
| Never plan locally while a pipeline job runs on the same stack | Both share the same state lock — one will fail |
| Never commit `.env` | It contains credentials |
| Applies run in the pipeline only | The pipeline is the source of truth; local applies bypass the audit trail |

---

## Reference

- Project repo: `C:\src\pve-01`
- GitLab project ID: `40518273`
- Proxmox node: `pve-node-01`
- Runner: `gitlab-runner-01`
