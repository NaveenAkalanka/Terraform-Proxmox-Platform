# Task 05 — Create a VM Template in Proxmox

## Overview

Before Terraform can create VMs, it needs a base image to clone from. This task creates a clean Ubuntu 26.04 LTS template in Proxmox. The template is built once, kept stopped, and Terraform clones it every time a new VM is needed.

**Template VMID:** 20000  
**Template Name:** Template-ubuntu-2604  
**OS:** Ubuntu 26.04 LTS (Resolute Raccoon)  
**Proxmox Node:** pve-node-01

---

## How Templates Work

```
Template (stopped, locked, never touched)
        ↓ clone
   dev-web-01 (2 cores, 4GB RAM, 30GB disk)
   dev-db-01  (4 cores, 8GB RAM, 100GB disk)
   dev-app-01 (2 cores, 2GB RAM, 20GB disk)
```

Each cloned VM is fully independent. Terraform overrides CPU, RAM, and disk values per VM — the template is just the base OS. Once cookies are baked, the cookie cutter is no longer needed for existing VMs.

---

## Template VM Specs

| Setting | Value | Reason |
|---------|-------|--------|
| VMID | 20000 | Convention — templates in 8000-20000 range |
| RAM | 2048MB | Sufficient for Ubuntu Server install |
| Cores | 1 | Enough for installation |
| Disk | 8GB | Minimum for a clean Ubuntu install |
| CPU | x86-64-v2-AES | Matches existing Proxmox VM setup |
| Network | vmbr0, virtio | Matches existing Proxmox VM setup |
| SCSI | virtio-scsi-single | Matches existing Proxmox VM setup |
| Boot order | ISO first | So it boots into the installer |

---

## Steps

### 1. Create the VM

Created manually through the Proxmox web UI with the settings above, using the Ubuntu 26.04 live server ISO.

```
local:iso/ubuntu-26.04-live-server-amd64.iso
```

Verified configuration:

```bash
qm config 20000
```

### 2. Install Ubuntu

Booted into the VM console via Proxmox web UI and installed Ubuntu with the following settings:

**Profile configuration:**

| Field | Value |
|-------|-------|
| Your name | `ubuntu` |
| Server name | `ubuntu-template` |
| Username | `ubuntu` |
| Password | (set during install) |

**Installation choices:**
- Minimized installation
- OpenSSH server enabled
- No extra packages
- No automatic updates

### 3. Clean Up Before Converting to Template

After installation and first login, run these commands to remove all machine-specific data. This ensures each cloned VM generates its own unique values on first boot.

**Update the system:**
```bash
sudo apt update && sudo apt upgrade -y
```

**Remove SSH host keys:**
```bash
sudo rm -f /etc/ssh/ssh_host_*
```

**Clear machine ID:**
```bash
sudo truncate -s 0 /etc/machine-id
sudo rm -f /var/lib/dbus/machine-id
sudo ln -s /etc/machine-id /var/lib/dbus/machine-id
```

**Clean apt cache:**
```bash
sudo apt clean
```

**Clear logs:**
```bash
sudo truncate -s 0 /var/log/wtmp
sudo truncate -s 0 /var/log/lastlog
```

**Shut down the VM:**
```bash
sudo shutdown -h now
```

### 4. Convert to Template

Run on the Proxmox host:

```bash
qm template 20000
```

Expected output:
```
Renamed "vm-20000-disk-0" to "base-20000-disk-0" in volume group "pve"
Logical volume pve/base-20000-disk-0 changed.
```

### 5. Verify

```bash
qm config 20000 | grep template
```

Expected output:
```
template: 1
```

---

## What Gets Carried Over to Clones

| Item | Carried Over | Notes |
|------|-------------|-------|
| Username & password | Yes | Intentional — how you log in after clone |
| Hostname | No | Cleared — clone generates its own |
| SSH host keys | No | Cleared — clone generates its own |
| Machine ID | No | Cleared — clone generates its own |
| Installed packages | Yes | Whatever was installed in the template |
| OS version | Yes | Ubuntu 26.04 LTS |

---

## Important Notes

- The template cannot be started or modified after conversion
- Deleting the template does not affect already cloned VMs
- Template only needs to exist when Terraform is creating new VMs
- VMID `20000` is referenced in the Terraform module as `template_id`

---

## Next Task

**Task 06 — Using the VM Module (Creating Your First VM with Terraform)**
