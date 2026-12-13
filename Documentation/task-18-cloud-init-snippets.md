# Task 18: Custom Cloud-Init Snippets

**Status:** ✅ Done
**Scope:** `environments/mgmt/vms` (owns snippets, SSH setup), `modules/vm` (two new inputs), Proxmox host (limited SSH user, snippets folder), temporary test VMs in `environments/dev/vms`
**Goal:** Install the QEMU guest agent on first boot with a Terraform-managed cloud-init snippet, so Proxmox can see inside VMs.

---

## Summary

| Part | Result |
|---|---|
| Storage check | `local` already allowed `snippets`; old installer media cleaned up to free space. |
| SSH requirement | Confirmed: the Proxmox API can't upload snippets, so the provider uses SSH (only for snippets). |
| Limited user | `snippet-upload`: no sudo, password locked, can write only `/var/lib/vz/snippets` |
| SSH key | Dedicated ed25519 key, restricted on the host, File variable in GitLab, only the path in `.env` |
| Lesson | A secret shown in a log or screenshot is exposed: erase **and rotate** (see "A secret in a log"). |
| Proxmox quirk | Proxmox deletes the snippets folder when its last snippet is removed, losing the permissions. Fixed with a root-owned `.keep` file and the sticky bit. |
| Permission | One extra read-only right so Terraform can read agent data |
| Design | First version used **user data** (hostname became `localhost`). Switched to **vendor data**: Proxmox keeps user/key/hostname, the snippet only adds the agent. |
| Proof | A test VM: hostname correct, agent `active`, agent reports the VM's IP. Removed afterwards. |

**Done when:**
- [x] A VM boots with the guest agent running
- [x] Proxmox shows the VM IP (verified through the agent with `qm agent ... network-get-interfaces`, the source the Summary tab uses; the UI itself wasn't checked before the VM was removed)
- [x] The snippet is managed in Git, not edited on the host

---

## Important Concepts

### The guest agent

A small program **inside** the VM that talks to Proxmox: reports IPs and OS details, allows clean shutdowns, freezes disks for consistent backups. Without it, Proxmox only sees the VM from outside.

Analogy: a hotel guest who answers the room phone. Without it, reception knows the room is occupied, but not who's inside.

`qm config <id>` shows `ipconfig0`, the IP Proxmox **told** cloud-init to set (a wish). The agent reports the IP the VM **actually has**.

### Snippets

A snippet is a cloud-init file you write yourself, stored on a Proxmox storage with the `snippets` content type (`local:snippets/<file>`).

| | Proxmox built-in cloud-init | Snippet |
|---|---|---|
| Analogy | A short form | A full recipe card |
| Can do | User, password, SSH key, IP, hostname | Anything cloud-init supports: packages, files, commands |

Snippets run at **first boot only**. They're recipes for new VMs, not a way to change running ones (that's Ansible's job).

### User data vs vendor data

| Slot | Effect | Use |
|---|---|---|
| **User data** (`user_data_file_id`) | **Replaces** Proxmox's generated user section: user, keys **and hostname** are no longer set by Proxmox | Only when you want full control. The snippet must create the user. |
| **Vendor data** (`vendor_data_file_id`) | **Added on top** of Proxmox's settings | Normal choice. Proxmox sets user/key/IP/hostname from the VM file, the snippet adds extras. |

Analogy: user data replaces the hotel's welcome pack with your own (so you must include the room key). Vendor data adds one item to the hotel's pack.

With user data there's **no fallback**: if the snippet is broken, there's no user and no key at all.

Diagnosing a new VM:

> Ping works, SSH refuses the key, agent silent → the snippet is the problem.
> Ping fails too → the network config or the VM itself is the problem.

### Why SSH, and how to make it safe

The Proxmox API can't upload snippets (provider maintainer, issue #2112), so the provider SSHes to the host for snippet uploads only. Everything else still uses the API token.

| SSH as | If the key leaks |
|---|---|
| root | Total control of the host |
| **`snippet-upload`** (no sudo, one writable folder) | Someone can change snippets. Contained. |

The provider docs say a non-root user needs passwordless `sudo` for uploads (example: `pvesm`, `qm`, `tee`). **Tested without sudo: snippet uploads work.** `pvesm` and `qm` would be dangerous to grant (delete any disk, control every VM). Test instead of trusting the broadest doc example.

Even a "limited" sudo is a door to root: many commands have escape hatches (an editor can open a root shell, a copy command can overwrite `/etc/passwd`).

### Layers of protection on the key

Several independent layers, so one mistake doesn't hand out the host: a user with no sudo that can write only the snippets folder, an SSH key restricted to known source machines and to no shell features, the key stored as a protected GitLab **File** variable (only its path on the PC), and `sensitive = true` on the Terraform variable.

### A secret in a log is an exposed secret

Erasing a log can't undo copies you don't know about. The response: **erase and rotate**. A rotated key makes every old copy useless. The same applies to a screenshot or a paste that shows part of a private key.

### Proxmox removes empty snippets folders

Reproduced by hand: deleting the last snippet removed the snippets folder, and Proxmox later recreated it with default permissions. During the first replacement apply, the delete and the upload ran at the same time, so the upload failed with `tee: ... No such file or directory`.

Fix: a placeholder file that keeps the folder from ever being empty, protected so the upload user can't delete it. Proven: the next snippet replacement ran without error.

### Plan vs apply

The plan doesn't SSH: it only reads (API) and evaluates `file(var.proxmox_ssh_key_path)`. The upload, and the SSH login, happen during **apply**. A successful plan proves the key file is readable, not that SSH works.

### Changing a VM's snippet rebuilds it

`vendor_data_file_id` changing shows `# forces replacement`. Pointing a VM at a different snippet means a new VM. Editing a snippet's **content** under the same name affects only VMs built afterwards.

### Guest agent permissions

Terraform gets only the right to **read** agent data (IPs, OS). The right to run commands inside every VM through the agent is never granted. Without the read right, the provider can't read IPs from the agent and the first apply waited minutes before warning.

---

## Scenario Reference

| Scenario | What happens / correct action |
|---|---|
| New VM needs the agent | Template `vm-guest-agent.tf`: `cloud_init_vendor_data_file_id = "local:snippets/guest-agent.yaml"`, `agent_enabled = true`, user/key as usual |
| Alpine VM | This snippet won't start the agent (OpenRC, no `systemctl`). Needs its own snippet. |
| Hostname is `localhost` | The VM uses a **user-data** snippet. Use vendor data instead. |
| Apply waits ~15 min with `agent_enabled = true` | Agent never answered: snippet failed, package install failed, or no network |
| `Permission check failed ...` on agent data | The pipeline's role is missing the agent read right |
| Snippet upload: `tee: ... No such file or directory` or `Permission denied` | Snippets folder removed or its permissions reset: restore the folder and its placeholder |
| SSH: `not from a permitted host (ip=...)` | The connection arrives from a machine the key isn't allowed from: check the real network path |
| Error shows the key text / `file name too long` | GitLab variable is type Variable: recreate as **File**, erase the log, rotate the key |
| A VM was stopped and the plan shows `started = false -> true` | Drift: the code says running, so apply starts it (`on_boot = false` VMs don't come back by themselves) |
| `local` storage nearly full | `du -sh /var/lib/vz/*`. VM disks on `local` and installer ISOs are the usual culprits. |
| Rebuilt VM on a reused IP | `ssh-keygen -R <ip>` first (capital `-R`) |

---

## Implementation

### Proxmox host

A dedicated system user for uploads (no sudo, password locked), the snippets folder made writable for that user's group only, a placeholder file in it, and the public key installed with source and feature restrictions. Exact commands and permissions are left out of this showcase copy.

Security tests (all passed): key login works; writing to `snippets` works; reading system files and other storage folders is refused; the folder survives a Proxmox delete of the last snippet.

### Key storage

| Where | How |
|---|---|
| PC | key file in the user's `.ssh` folder; `.env` holds only its path in `TF_VAR_proxmox_ssh_key_path` |
| GitLab | CI/CD variable `TF_VAR_proxmox_ssh_key_path`, **Type: File**, Protected |

A path goes in `.env`, not the key: `load-env.ps1` reads one line at a time, and one secret should have one home.

### `environments/mgmt/vms/_provider.tf`

```hcl
provider "proxmox" {
  endpoint  = var.proxmox_endpoint
  api_token = var.proxmox_api_token
  insecure  = true

  # SSH is used ONLY for snippet uploads (the Proxmox API can't upload snippets).
  # Limited Linux user: can write to /var/lib/vz/snippets and nothing else.
  ssh {
    username    = "snippet-upload"
    private_key = file(var.proxmox_ssh_key_path)

    node {
      name    = "pve-node-01"
      address = "10.20.30.10"
    }
  }
}

variable "proxmox_ssh_key_path" {
  type        = string
  description = "Path to the snippet-upload SSH private key (GitLab: File variable; PC: .env)"
  sensitive   = true
}
```

Only `mgmt/vms` has SSH settings. Other stacks never get SSH.

### `environments/mgmt/vms/_snippets.tf`

```hcl
resource "proxmox_virtual_environment_file" "guest_agent" {
  content_type = "snippets"
  datastore_id = "local"
  node_name    = "pve-node-01"

  source_raw {
    file_name = "guest-agent.yaml"
    data      = <<-EOT
      #cloud-config
      package_update: true
      packages:
        - qemu-guest-agent
      runcmd:
        - systemctl start qemu-guest-agent
    EOT
  }
}

output "snippets" {
  description = "Cloud-init snippets: name => file ID (vendor data: cloud_init_vendor_data_file_id)"
  value = {
    guest_agent = proxmox_virtual_environment_file.guest_agent.id
  }
}
```

`<<-EOT` is a heredoc. The `-` strips the indentation, so `#cloud-config` is the very first thing in the file (cloud-init ignores the file otherwise).

### `modules/vm` (two optional inputs)

```hcl
      # inside initialization { }
      user_data_file_id   = var.cloud_init_user_data_file_id
      vendor_data_file_id = var.cloud_init_vendor_data_file_id

      dynamic "user_account" {
        for_each = var.cloud_init_user_data_file_id == null ? [1] : []
        content {
          username = var.cloud_init_user
          password = var.cloud_init_password
          keys     = var.cloud_init_ssh_keys
        }
      }
```

Both variables default to `null` with a validation rule (`<storage>:snippets/<file>`), the module's first validation rules. With `null`, behaviour is exactly as before: no snippet, built-in user block sent.

### Test VMs (dev, removed)

| VM | Snippet type | Result |
|---|---|---|
| 8813 | User data (`debian-guest-agent.yaml`, created the user itself) | Agent worked, hostname `localhost`, slow apply + permission warning |
| 8814 | Vendor data (`guest-agent.yaml`) + built-in user | Agent `active`, hostname `Agent-Test`, IP reported by the agent |

### Templates

| File | Use |
|---|---|
| `Documentation/Templates/vm-guest-agent.tf` | Debian/Ubuntu/Rocky VM from a managed image with the vendor-data snippet and `agent_enabled = true` |

### Commits on main

- `feat(mgmt-vms): SSH for snippet uploads as limited user snippet-upload; upload test snippet`
- `fix(mgmt-vms): mark SSH key path variable sensitive`
- `feat(vm-module): optional cloud-init user data snippet (cloud_init_user_data_file_id)`
- `feat(mgmt-vms): Debian guest-agent cloud-init snippet; remove SSH upload test`
- `test(dev-vms): Debian VM with guest agent installed via cloud-init snippet`
- `feat(vm-module): optional cloud-init vendor data snippet (cloud_init_vendor_data_file_id)`
- `refactor(mgmt-vms): guest-agent snippet as vendor data (keeps Proxmox user/key/hostname)`
- `test(dev-vms): rebuild Agent-Test with vendor-data guest agent snippet`
- `chore(dev-vms): remove Task 18 agent test VM`

---

## Mistakes and Lessons

| What | Lesson |
|---|---|
| Ran `ssh-keygen` with `$env:USERPROFILE` on the Proxmox host | Check the prompt (`PS ...>` vs `root@...`) before running. A stray private key was created on the host and deleted. |
| The key's source restriction refused the PC | Proxmox sees where a connection **arrives from**, which isn't always the machine you're sitting at. The SSH log names the refused IP. |
| GitLab variable created as type **Variable**, not **File** | The key text would reach Terraform as text and can end up in a job log. Set the Type first, paste last. |
| The Terraform variable wasn't `sensitive` | Mark every variable that can hold or point at a secret as `sensitive = true` |
| Screenshot of the GitLab form after pasting the key | Never screenshot a secret's Value box. Show the variable **list** instead. |
| Assumed the docs' `sudo` list was required | Test the tightest setup first. Snippets work without sudo. |
| Snippet replacement failed: folder vanished | Reproduce by hand to find the cause (Proxmox removes empty snippet folders) before changing anything |
| Hostname `localhost` with a user-data snippet | Prefer vendor data: add to Proxmox's settings instead of replacing them |
| Sent plan job output as if it were the apply | A passing plan job changes nothing. The apply job waits for a click. |
| Filter hid the plan's real message | Add `2>&1` and `No changes` to plan filters |
