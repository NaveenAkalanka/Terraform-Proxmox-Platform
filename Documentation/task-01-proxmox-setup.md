# Task 01 — Proxmox Setup for Terraform

## Overview

Before writing any Terraform code, Proxmox needs a dedicated service account with scoped permissions and an API token. This avoids using `root` for automation and follows the principle of least privilege.

**Proxmox Version:** Virtual Environment 9.1.9
**Provider (upcoming):** `bpg/proxmox` ~> 0.106

---

## Steps

### 1. Create a Custom Role

A custom role called `TerraformRole` is created with only the privileges the `bpg/proxmox` provider needs for the resources this repo manages (VMs, containers, storage content, pools, firewall). Start small and add a privilege only when an error names it.

> **Note:** `VM.Monitor` was removed in Proxmox VE 9.x and must be excluded. Including it causes a `Parameter verification failed` error.

```bash
pveum role add TerraformRole -privs "<comma-separated privilege list>"
```

> The exact privilege list is intentionally left out of this sanitized showcase copy.

### 2. Create the Service Account User

A Proxmox-realm user (`@pve`) is used — no Linux system account is needed.

```bash
pveum user add automation@pve --comment "Terraform service account"
```

### 3. Assign the Role

The role is assigned at the root path (`/`) so Terraform can manage resources across all nodes, datastores, and pools.

```bash
pveum aclmod / -user automation@pve -role TerraformRole
```

### 4. Generate an API Token

```bash
pveum user token add automation@pve gitlab-ci --privsep=0
```

- `privsep=0`: the token inherits the user's permissions (later replaced by per-environment tokens with privilege separation, Task 27)
- The token secret is shown **once only** at creation time

**Token ID format:**
```
automation@pve!gitlab-ci
```

**Token value format (UUID):**
```
00000000-0000-0000-0000-000000000000
```

> Store the token value in a password manager immediately. It cannot be retrieved from Proxmox again after creation. If lost, delete and recreate the token.

### 5. Verify the Token

Run from any machine on the local network (tested from the GitLab Runner):

```bash
curl -k \
  -H 'Authorization: PVEAPIToken=automation@pve!gitlab-ci=<TOKEN-VALUE>' \
  https://<PROXMOX-IP>:8006/api2/json/version
```

Expected response:

```json
{"data":{"release":"9.1","version":"9.1.9"}}
```

---

## Known Issues Encountered

| Issue | Cause | Fix |
|-------|-------|-----|
| `Parameter verification failed: invalid privilege 'VM.Monitor'` | `VM.Monitor` was removed in PVE 9.x | Excluded from role privileges |
| `401 Authentication failed` from curl | Token secret was truncated when copied | Deleted and recreated the token, copied the full UUID |
| Bash eating `!` in token ID | `!` triggers history expansion inside double quotes | Use single quotes around the Authorization header value |

---

## Reference Commands

```bash
# List all roles
pveum role list

# View a specific role's privileges
pveum role list TerraformRole

# List tokens for a user
pveum user token list automation@pve

# Delete a token (if recreating)
pveum user token remove automation@pve gitlab-ci

# List all users
pveum user list
```

---

## Next Task

**Task 02 — GitLab Repository Structure**
