# Proxmox + Terraform + Cloud-Init: End-to-End Implementation and Validation

## 1. Purpose

This document records the complete work carried out to extend and validate a reusable Terraform module for Proxmox virtual machines with cloud-init support.

The work covered:

- Existing Proxmox template-clone workflow
- Cloud-init template-clone workflow
- Direct deployment from QCOW2 cloud images
- Static networking
- SSH key injection
- Custom cloud-init users
- Package-upgrade behavior
- Per-VM CPU type overrides
- GitLab CI/CD execution
- Terraform remote state
- Cross-distribution validation using Alpine Linux, Debian, and Rocky Linux
- Error investigation, root-cause analysis, and fixes
- Final Terraform drift validation

The main goal was to prove that one reusable Terraform VM module could support multiple Proxmox VM deployment patterns without requiring separate modules for each operating system or image type.

---

## 2. Final Result

The main objective was completed successfully.

The reusable Terraform VM module now supports:

1. Normal Proxmox template cloning
2. Cloud-init template cloning
3. Direct QCOW2 cloud-image deployment
4. Optional Proxmox cloud-init configuration
5. Per-VM cloud-init package-upgrade behavior
6. Per-VM CPU model overrides
7. Static IPv4 configuration
8. SSH public-key injection
9. Custom cloud-init users
10. Different Linux distributions using the same module

Final Terraform validation returned:

```text
No changes. Your infrastructure matches the configuration.
```

This confirmed that Terraform configuration, Terraform state, and the real Proxmox infrastructure were synchronized.

---

## 3. Environment

### 3.1 Proxmox

Proxmox node:

```text
pve-node-01
```

Observed Proxmox host address:

```text
10.20.30.10
```

Primary VM network:

```text
Subnet:  10.20.30.0/24
Gateway: 10.20.30.1
Bridge:  vmbr0
```

### 3.2 Proxmox Storage

`local` is directory storage at:

```text
/var/lib/vz
```

Relevant content types:

```text
vztmpl, iso, backup, snippets, import, images
```

Cloud images were stored under:

```text
/var/lib/vz/import/
```

`local-lvm` is LVM-thin storage and supports:

```text
images, rootdir
```

It was used for VM disks and cloud-init disks.

### 3.3 Terraform Provider

Provider:

```text
bpg/proxmox
```

Configured version:

```hcl
~> 0.106
```

GitLab Runner installed:

```text
bpg/proxmox v0.106.0
```

Provider configuration:

```hcl
provider "proxmox" {
  endpoint  = var.proxmox_endpoint
  api_token = var.proxmox_api_token
  insecure  = true
}
```

The API token secret was stored in GitLab CI/CD variables and was not committed to the repository.

### 3.4 GitLab Runner

Runner:

```text
gitlab-runner-01
```

Executor:

```text
Shell (bash)
```

Observed GitLab Runner version:

```text
18.11.3
```

Terraform state backend:

```text
GitLab HTTP backend
```

The pipeline exported:

```bash
export TF_HTTP_USERNAME="gitlab-ci-token"
export TF_HTTP_PASSWORD="${CI_JOB_TOKEN}"
```

Terraform initialization used the GitLab Terraform-state API for state, lock, and unlock operations.

---

## 4. Original Terraform VM Module

The project already had a reusable VM module located at:

```text
../../../modules/vm
```

An existing normal template-based VM call used the module like this:

```hcl
module "dev_web_01" {
  source = "../../../modules/vm"

  vm_name     = "dev-web-01"
  template_id = 20000
}
```

The goal was to extend this same module instead of creating separate modules for normal templates, cloud-init templates, and direct QCOW2 images.

---

## 5. Final Module Design

The module was extended so that behavior is controlled by variables.

```text
direct_image_enabled = false
    -> use clone block

direct_image_enabled = true
    -> omit clone block
    -> use disk import_from

cloud_init_enabled = false
    -> no initialization block

cloud_init_enabled = true
    -> add Proxmox initialization block
```

This kept one module reusable across all deployment types.

---

## 6. Final `variables.tf` Design

```hcl
variable "vm_name" {
  type        = string
  description = "Name of the VM"
}

variable "node_name" {
  type        = string
  description = "Proxmox node name"
  default     = "pve-node-01"
}

variable "vm_id" {
  type        = number
  description = "Proxmox VM ID"
}

variable "template_id" {
  type        = number
  description = "VMID of the Proxmox template to clone from"
  default     = null
}

variable "cpu_cores" {
  type        = number
  description = "Number of CPU cores"
  default     = 2
}

variable "cpu_type" {
  type        = string
  description = "Proxmox CPU type"
  default     = "x86-64-v2-AES"
}

variable "memory_mb" {
  type        = number
  description = "Memory in MB"
  default     = 2048
}

variable "disk_size_gb" {
  type        = number
  description = "Disk size in GB"
  default     = 20
}

variable "datastore_id" {
  type        = string
  description = "Proxmox storage ID"
  default     = "local-lvm"
}

variable "network_bridge" {
  type        = string
  description = "Network bridge"
  default     = "vmbr0"
}

variable "firewall" {
  type        = bool
  description = "Enable firewall on network device"
  default     = true
}

variable "on_boot" {
  type        = bool
  description = "Start VM automatically on host boot"
  default     = true
}

variable "agent_enabled" {
  type        = bool
  description = "Enable QEMU guest agent"
  default     = false
}

variable "os_type" {
  type        = string
  description = "OS type (l26 for Linux, win11 for Windows etc)"
  default     = "l26"
}

variable "tags" {
  type        = list(string)
  description = "Tags to apply to the VM"
  default     = ["terraform"]
}

variable "description" {
  type        = string
  description = "VM description"
  default     = "Managed by Terraform"
}

variable "cloud_init_enabled" {
  type        = bool
  description = "Enable Proxmox cloud-init configuration"
  default     = false
}

variable "cloud_init_user" {
  type        = string
  description = "Cloud-init username"
  default     = null
}

variable "cloud_init_password" {
  type        = string
  description = "Cloud-init password"
  default     = null
  sensitive   = true
}

variable "cloud_init_ssh_keys" {
  type        = list(string)
  description = "SSH public keys added by cloud-init"
  default     = []
}

variable "cloud_init_ipv4_address" {
  type        = string
  description = "IPv4 address in CIDR notation or dhcp"
  default     = "dhcp"
}

variable "cloud_init_ipv4_gateway" {
  type        = string
  description = "IPv4 gateway. Leave null when using DHCP"
  default     = null
}

variable "direct_image_enabled" {
  type        = bool
  description = "Create VM directly from an existing Proxmox cloud image instead of cloning a template"
  default     = false
}

variable "direct_image_id" {
  type        = string
  description = "Existing Proxmox import image ID, for example local:import/alpine.qcow2"
  default     = null
}

variable "cloud_init_upgrade" {
  type        = bool
  description = "Enable provider-managed cloud-init package upgrade"
  default     = true
}
```

Important design decision: `cloud_init_upgrade` remains configurable because different distributions behaved differently.

---

## 7. Final `main.tf` Design

```hcl
resource "proxmox_virtual_environment_vm" "this" {
  name        = var.vm_name
  node_name   = var.node_name
  vm_id       = var.vm_id
  description = var.description
  tags        = var.tags
  on_boot     = var.on_boot

  dynamic "clone" {
    for_each = var.direct_image_enabled ? [] : [1]

    content {
      vm_id = var.template_id
      full  = true
    }
  }

  dynamic "initialization" {
    for_each = var.cloud_init_enabled ? [1] : []

    content {
      datastore_id = var.datastore_id
      upgrade      = var.cloud_init_upgrade

      ip_config {
        ipv4 {
          address = var.cloud_init_ipv4_address
          gateway = var.cloud_init_ipv4_gateway
        }
      }

      user_account {
        username = var.cloud_init_user
        password = var.cloud_init_password
        keys     = var.cloud_init_ssh_keys
      }
    }
  }

  cpu {
    cores   = var.cpu_cores
    sockets = 1
    type    = var.cpu_type
  }

  memory {
    dedicated = var.memory_mb
    floating  = 0
  }

  disk {
    datastore_id = var.datastore_id
    interface    = "scsi0"
    size         = var.disk_size_gb
    iothread     = true
    discard      = "ignore"

    import_from = var.direct_image_enabled ? var.direct_image_id : null
  }

  network_device {
    bridge   = var.network_bridge
    model    = "virtio"
    firewall = var.firewall
  }

  operating_system {
    type = var.os_type
  }

  vga {
    type   = "std"
    memory = 16
  }

  agent {
    enabled = var.agent_enabled
  }

  scsi_hardware = "virtio-scsi-single"
}
```

---

## 8. Supported Deployment Modes

### 8.1 Normal Proxmox Template Clone

When:

```hcl
direct_image_enabled = false
cloud_init_enabled   = false
```

Terraform creates a `clone` block and no cloud-init `initialization` block.

### 8.2 Cloud-Init Template Clone

When:

```hcl
direct_image_enabled = false
cloud_init_enabled   = true
```

Terraform clones an existing Proxmox template and adds Proxmox cloud-init initialization data.

### 8.3 Direct QCOW2 Cloud Image

When:

```hcl
direct_image_enabled = true
```

The `clone` block is omitted and the disk uses:

```hcl
import_from = var.direct_image_id
```

---

## 9. Cloud Images Used

The import directory eventually contained:

```text
/var/lib/vz/import/
```

with:

```text
alpine-3.24.2-x86_64-cloudinit-r0.qcow2
debian-13-generic-amd64.qcow2
Rocky-10-GenericCloud.latest.x86_64.qcow2
Rocky-9-GenericCloud.latest.x86_64.qcow2
```

---

## 10. SSH Public Key Used

```text
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal
```

No private key was committed.

---

## 11. Test VM Inventory

| VM ID | VM Name | Purpose |
|---:|---|---|
| 20001 | alpine-3.24-cloud-template | Alpine source/template |
| 20002 | alpine-tf-test | Alpine cloud-init template clone |
| 20003 | alpine-direct-test | Alpine direct QCOW2 test |
| 20004 | debian-direct-test | Debian 13 direct QCOW2 test |
| 20005 | rocky-direct-test | Rocky direct QCOW2 test |

---

## 12. Alpine Template-Clone Test

Configuration used approximately:

```hcl
module "alpine_test" {
  source = "../../../modules/vm"

  vm_name     = "alpine-tf-test"
  vm_id       = 20002
  template_id = 20001

  cpu_cores    = 1
  memory_mb    = 512
  disk_size_gb = 2

  cloud_init_enabled = true
  cloud_init_upgrade = false

  cloud_init_user     = "ops"
  cloud_init_password = var.lxc_password

  cloud_init_ipv4_address = "dhcp"
}
```

The important override was:

```hcl
cloud_init_upgrade = false
```

---

## 13. Alpine Direct QCOW2 Test

Final direct Alpine configuration:

```hcl
module "alpine_direct_test" {
  source = "../../../modules/vm"

  vm_name = "alpine-direct-test"
  vm_id   = 20003

  cpu_cores    = 1
  memory_mb    = 512
  disk_size_gb = 2

  direct_image_enabled = true
  direct_image_id      = "local:import/alpine-3.24.2-x86_64-cloudinit-r0.qcow2"

  cloud_init_enabled = true
  cloud_init_upgrade = false

  cloud_init_user = "alpine"

  cloud_init_ssh_keys = [
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"
  ]

  cloud_init_ipv4_address = "10.20.30.13/24"
  cloud_init_ipv4_gateway = "10.20.30.1"
}
```

---

## 14. Alpine Cloud-Init Result

Cloud-init completed with:

```text
status: done
extended_status: degraded done
boot_status_code: enabled-by-sysvinit
detail: DataSourceNoCloud [seed=/dev/sr0]
errors: []
```

Recoverable warnings included:

```text
'user' of type string is deprecated in 22.2 and scheduled to be removed in 27.2. Use 'users' list instead.
```

and:

```text
Unable to activate module keys_to_console, helper tool not found at /usr/lib/cloud-init/write-ssh-key-fingerprints
```

These warnings were non-fatal.

---

## 15. Alpine Custom-User Problem

When the stock Alpine cloud image was configured with:

```hcl
cloud_init_user = "ops"
```

SSH login worked and networking worked, but cloud-init reported:

```text
Invalid doas rule 'permit nopass alpine' for user 'ops', not writing any doas rules for user!
```

and:

```text
Not unlocking password for user ops...
```

Inspection of `/etc/cloud/cloud.cfg` showed:

```yaml
default_user:
  name: alpine
  lock_passwd: False
  gecos: alpine Cloud User
  groups: [adm, wheel]
  doas:
    - permit nopass alpine
  sudo: ["ALL=(ALL) NOPASSWD:ALL"]
  shell: /bin/ash

network:
  renderers: ['eni']
```

The image hardcodes:

```yaml
doas:
  - permit nopass alpine
```

Changing the default user to `ops` therefore creates a privilege-rule mismatch.

Conclusion: this is an Alpine image behavior, not a generic Terraform or Proxmox problem.

Using:

```hcl
cloud_init_user = "alpine"
```

avoids this mismatch with the stock image.

---

## 16. Alpine Package-Upgrade Failure

When:

```hcl
cloud_init_upgrade = true
```

was used on Alpine, cloud-init failed during package upgrade:

```text
('package_update_upgrade_install', ProcessExecutionError(
"Command: ['apk', '--quiet', 'upgrade', '--update-cache', '--available']
Exit code: 99"))
```

Final Alpine setting:

```hcl
cloud_init_upgrade = false
```

This disables only the first-boot package-upgrade action, not cloud-init itself.

Later package management can be done manually or, preferably, through Ansible.

---

## 17. Proxmox-Generated Cloud-Init User Data

A native Proxmox cloud-init dump looked like:

```yaml
#cloud-config
hostname: alpine-direct-test
manage_etc_hosts: true
fqdn: alpine-direct-test
user: ops
password: <redacted>
ssh_authorized_keys:
  - <SSH public key>
chpasswd:
  expire: False
users:
  - default
package_upgrade: true
```

The important compatibility warning is the old string form:

```yaml
user: ops
```

New cloud-init versions prefer a `users:` list.

---

## 18. Cloud-Init Deprecation Warning

Across the tested distributions, cloud-init reported variants of:

```text
'user' of type string is deprecated in 22.2 and scheduled to be removed in 27.2. Use 'users' list instead.
```

This warning is not caused by the Terraform module itself.

The flow is effectively:

```text
Terraform
    |
    v
BPG Proxmox provider
    |
    v
Proxmox ciuser
    |
    v
Proxmox generates old-style user field
    |
    v
cloud-init reports deprecation warning
```

Current meaning:

```text
deprecated != broken
```

The tested VMs still reached:

```text
status: done
errors: []
```

The long-term concern is future compatibility if cloud-init removes support for the old string-form `user:` key before Proxmox updates its generator.

---

## 19. Custom Cloud-Init Snippet Experiment

A Terraform-managed custom cloud-init snippet was briefly tested using a `proxmox_virtual_environment_file` resource.

The provider attempted SSH access to:

```text
10.20.30.10:22
```

and failed with:

```text
failed to open SSH client: unable to authenticate user "" over SSH to "10.20.30.10:22"
```

The provider configuration had Proxmox API access but no provider SSH configuration.

A Proxmox account existed as:

```text
automation@pve
```

but the project intentionally chose not to introduce SSH complexity solely for snippet management.

Decision:

```text
Do not use Terraform-managed cloud-init snippets in the current design.
```

Snippet-related variables/resources were removed.

Final preference:

```text
Basic Proxmox cloud-init
+
pre-baked/custom image when distribution-specific behavior must be changed
```

---

## 20. Debian 13 Test

Image:

```text
debian-13-generic-amd64.qcow2
```

Configuration:

```hcl
module "debian_direct_test" {
  source = "../../../modules/vm"

  vm_name = "debian-direct-test"
  vm_id   = 20004

  cpu_cores    = 1
  memory_mb    = 512
  disk_size_gb = 4

  direct_image_enabled = true
  direct_image_id      = "local:import/debian-13-generic-amd64.qcow2"

  cloud_init_enabled = true
  cloud_init_upgrade = true
  cloud_init_user    = "ops"

  cloud_init_ssh_keys = [
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"
  ]

  cloud_init_ipv4_address = "10.20.30.14/24"
  cloud_init_ipv4_gateway = "10.20.30.1"
}
```

Terraform plan:

```text
Plan: 1 to add, 0 to change, 0 to destroy.
```

---

## 21. Debian Cloud-Init Result

Initial status:

```text
status: running
extended_status: degraded running
errors: []
```

After:

```bash
cloud-init status --wait
```

cloud-init completed.

Final status:

```text
status: done
extended_status: degraded done
boot_status_code: enabled-by-generator
detail: DataSourceNoCloud [seed=/dev/sr0]
errors: []
```

Only the old `user:` deprecation warning remained.

Debian successfully validated:

- direct QCOW2 import
- custom user `ops`
- SSH key login
- static networking
- first-boot package upgrade
- cloud-init completion

---

## 22. Debian Cloud-Init Version

The Debian VM reported:

```bash
cloud-init --version
```

as:

```text
/usr/bin/cloud-init 25.1.4
```

This version still accepts the deprecated string-form `user:` key.

---

## 23. Rocky Linux Initial Test

The first Rocky image tested was:

```text
Rocky-10-GenericCloud.latest.x86_64.qcow2
```

Initial Terraform values included:

```hcl
disk_size_gb = 5
```

and the module default CPU model:

```hcl
cpu_type = "x86-64-v2-AES"
```

---

## 24. Rocky 10 Disk Resize Error

Terraform apply failed with:

```text
Error: VM disk resize
```

and:

```text
TASK ERROR: shrinking disks is not supported
```

The image was inspected with:

```bash
qemu-img info /var/lib/vz/import/Rocky-10-GenericCloud.latest.x86_64.qcow2
```

Result:

```text
file format: qcow2
virtual size: 10 GiB (10737418240 bytes)
disk size: 520 MiB
```

Important distinction:

```text
virtual size = 10 GiB
actual compressed QCOW2 file size = 520 MiB
```

Terraform requested 5 GB, so Proxmox effectively attempted:

```text
10 GB -> 5 GB
```

Proxmox does not support shrinking disks in this workflow.

Fix:

```hcl
disk_size_gb = 10
```

or larger.

---

## 25. Terraform Tainted Resource After Failed Apply

The failed Rocky creation partially created VM `20005`.

The next plan showed:

```text
module.rocky_direct_test.proxmox_virtual_environment_vm.this is tainted, so must be replaced
```

with:

```text
Plan: 1 to add, 0 to change, 1 to destroy.
```

This was expected because creation failed part way through.

---

## 26. Rocky 10 Boot Loop

After the disk-size issue was fixed, Rocky 10 deployed but continuously rebooted immediately after GRUB.

Proxmox logs were checked with:

```bash
journalctl --since "10 minutes ago" | grep -E "20005|rocky-direct-test"
```

The result showed VNC proxy activity but no repeated Proxmox restart action.

A more specific search:

```bash
journalctl --since "15 minutes ago" | grep -Ei "20005.*(start|stop|shutdown|reboot|reset)|qmeventd.*20005"
```

showed only one VM start.

Conclusion:

```text
Proxmox was not repeatedly restarting the VM.
```

The reboot occurred inside the guest during early boot.

---

## 27. Rocky 10 GRUB Investigation

GRUB loaded correctly.

The normal kernel rebooted after GRUB handed control to it.

The rescue kernel also rebooted at the same point.

This ruled out a single kernel-entry issue and pointed toward a lower-level compatibility problem.

---

## 28. CPU Type Override Added to Module

The module originally hardcoded:

```hcl
type = "x86-64-v2-AES"
```

inside `main.tf`.

This prevented per-VM CPU overrides.

A new variable was added:

```hcl
variable "cpu_type" {
  type        = string
  description = "Proxmox CPU type"
  default     = "x86-64-v2-AES"
}
```

The CPU block was changed from:

```hcl
cpu {
  cores   = var.cpu_cores
  sockets = 1
  type    = "x86-64-v2-AES"
}
```

To:

```hcl
cpu {
  cores   = var.cpu_cores
  sockets = 1
  type    = var.cpu_type
}
```

The Rocky test then used:

```hcl
cpu_type = "host"
```

Terraform correctly planned:

```text
type = "x86-64-v2-AES" -> "host"
```

with:

```text
Plan: 0 to add, 1 to change, 0 to destroy.
```

---

## 29. Proxmox CPU Change Verification

Because Rocky still rebooted, pending/current config was checked:

```bash
qm pending 20005
```

The result showed:

```text
cur cpu: host
```

Therefore the new CPU model was already active.

---

## 30. Proxmox Host CPU

Host CPU:

```text
<older low-power embedded CPU, x86-64-v2 only>
```

Checked with:

```bash
lscpu | grep -E "Model name|Flags"
```

Relevant flags included:

```text
avx
bmi1
```

but key x86-64-v3 features such as these were absent:

```text
avx2
bmi2
fma
```

---

## 31. x86-64 Capability Check

The host was checked with:

```bash
/lib64/ld-linux-x86-64.so.2 --help | grep x86-64
```

Result:

```text
x86-64-v4
x86-64-v3
x86-64-v2 (supported, searched)
```

Only `x86-64-v2` was marked as supported/searched.

---

## 32. Rocky 10 Root Cause

Rocky Linux 10 requires an x86-64-v3 CPU baseline.

The Proxmox host's CPU supports only the x86-64-v2 level.

Therefore:

```text
Rocky Linux 10
requires x86-64-v3

Current host CPU
supports only x86-64-v2 level

GRUB loads
-> Rocky kernel starts
-> CPU requirement is not met
-> guest fails/reboots
```

This was not a Terraform bug, cloud-init bug, Proxmox restart bug, or bad QCOW2 import.

---

## 33. Rocky 9 Replacement

Rocky Linux 9 was downloaded:

```text
Rocky-9-GenericCloud.latest.x86_64.qcow2
```

The image was checked with:

```bash
qemu-img info /var/lib/vz/import/Rocky-9-GenericCloud.latest.x86_64.qcow2
```

Result:

```text
file format: qcow2
virtual size: 10 GiB (10737418240 bytes)
disk size: 616 MiB
```

Therefore Rocky 9 also required:

```hcl
disk_size_gb = 10
```

or larger.

---

## 34. Rocky Image Replacement and Terraform Behavior

The Rocky configuration was changed from:

```hcl
direct_image_id = "local:import/Rocky-10-GenericCloud.latest.x86_64.qcow2"
```

To:

```hcl
direct_image_id = "local:import/Rocky-9-GenericCloud.latest.x86_64.qcow2"
```

Terraform initially planned the image change as an in-place update:

```text
~ update in-place
```

Because `import_from` is fundamentally an image-import input used to construct a disk, an in-place root-disk image swap was not treated as a safe test approach.

A clean recreation was preferred.

---

## 35. Manual VM Removal for Clean Recreation

Because Terraform execution occurred in GitLab Runner, manual Terraform state surgery was avoided.

The failed Rocky VM was removed directly on Proxmox:

```bash
qm destroy 20005 --purge 1
```

The next normal GitLab plan detected:

```text
Objects have changed outside of Terraform
```

and:

```text
module.rocky_direct_test.proxmox_virtual_environment_vm.this has been deleted
```

Terraform then planned:

```text
Plan: 1 to add, 0 to change, 0 to destroy.
```

This allowed the normal GitLab apply pipeline to recreate the VM cleanly from Rocky 9.

---

## 36. Final Rocky 9 Configuration

```hcl
module "rocky_direct_test" {
  source = "../../../modules/vm"

  vm_name = "rocky-direct-test"
  vm_id   = 20005

  cpu_cores = 1
  cpu_type  = "host"

  memory_mb    = 1024
  disk_size_gb = 10

  direct_image_enabled = true
  direct_image_id      = "local:import/Rocky-9-GenericCloud.latest.x86_64.qcow2"

  cloud_init_enabled = true
  cloud_init_upgrade = true
  cloud_init_user    = "ops"

  cloud_init_ssh_keys = [
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzagai0R05+sfPNy7Hazz1QTzpCKVUc/pBa9X/DlJbg ops@example.internal"
  ]

  cloud_init_ipv4_address = "10.20.30.15/24"
  cloud_init_ipv4_gateway = "10.20.30.1"
}
```

Rocky 9 booted successfully and SSH access worked.

---

## 37. Rocky Cloud-Init Permission Difference

Running:

```bash
cloud-init status --long
```

as the normal Rocky user produced:

```text
PermissionError: [Errno 13] Permission denied: '/run/cloud-init/cloud.cfg'
```

This was not a cloud-init failure.

The correct command was:

```bash
sudo cloud-init status --long
```

---

## 38. Rocky Cloud-Init Result

Initial status:

```text
status: running
extended_status: degraded running
errors: []
```

After:

```bash
sudo cloud-init status --wait
```

cloud-init completed.

Final result:

```text
status: done
extended_status: degraded done
boot_status_code: enabled-by-generator
last_update: Thu, 01 Jan 1970 00:17:59 +0000
detail: DataSourceNoCloud [seed=/dev/sr0]
errors: []
```

Only the same Proxmox-generated `user:` deprecation warning remained.

The first-boot upgrade took much longer than Debian, approximately 18 minutes according to the cloud-init timestamp.

---

## 39. Final Cross-Distribution Result

| Distribution | Direct QCOW2 | Custom User | Static IP | SSH Key | `cloud_init_upgrade` | Final Result |
|---|---:|---:|---:|---:|---:|---|
| Alpine 3.24 | Yes | Works with image caveat | Yes | Yes | `false` recommended | Works |
| Debian 13 | Yes | Yes | Yes | Yes | `true` | Works |
| Rocky 9 | Yes | Yes | Yes | Yes | `true` | Works |
| Rocky 10 | Image imports | Not reached | Configured | Configured | N/A | Host CPU incompatible |

---

## 40. Distribution-Specific Notes

### Alpine 3.24

Recommended:

```hcl
cloud_init_upgrade = false
cloud_init_user    = "alpine"
```

Use image:

```text
alpine-3.24.2-x86_64-cloudinit-r0.qcow2
```

Reasons:

- stock image contains Alpine-specific doas configuration
- first-boot package upgrade failed with exit code 99

### Debian 13

Works cleanly with:

```hcl
cloud_init_upgrade = true
cloud_init_user    = "ops"
```

Use image:

```text
debian-13-generic-amd64.qcow2
```

### Rocky Linux 9

Works with:

```hcl
cloud_init_upgrade = true
cloud_init_user    = "ops"
cpu_type           = "host"
disk_size_gb       = 10
```

Use image:

```text
Rocky-9-GenericCloud.latest.x86_64.qcow2
```

### Rocky Linux 10

Do not use on the current Proxmox host.

The current host CPU does not meet Rocky 10's x86-64-v3 minimum CPU baseline.

---

## 41. QCOW2 Disk-Size Rule

Before deploying any new direct QCOW2 image, always inspect it:

```bash
qemu-img info /var/lib/vz/import/<image>.qcow2
```

Pay attention to:

```text
virtual size
```

not only:

```text
disk size
```

Example:

```text
virtual size: 10 GiB
disk size: 616 MiB
```

Safe rule:

```text
disk_size_gb >= QCOW2 virtual size
```

Proxmox can grow a disk but does not support shrinking the disk in this workflow.

---

## 42. Cloud Image Lifecycle

After a QCOW2 image is imported into a VM, the resulting VM disk is independent from the original source QCOW2 file.

Deleting the source QCOW2 does not break an already-created VM.

However, deleting it prevents future direct deployments from that image.

For repeatable Terraform deployments, keep required source images under:

```text
/var/lib/vz/import/
```

---

## 43. Terraform Drift Behavior

Terraform drift detection does not depend on cloud-init.

Terraform tracks Proxmox-side VM configuration through the provider and state.

Examples of Proxmox-side drift Terraform can detect include:

- CPU changes
- memory changes
- disk configuration
- network device changes
- tags
- VM metadata
- cloud-init configuration stored in Proxmox

Terraform does not normally detect arbitrary changes made inside the guest OS, such as:

- manually installed packages
- manually created users
- modified application config
- files edited inside the VM

Those belong to guest configuration management.

---

## 44. Terraform vs Cloud-Init vs Ansible

Recommended responsibility split:

```text
Terraform
-> infrastructure lifecycle

cloud-init
-> first-boot/bootstrap configuration

Ansible
-> ongoing guest OS configuration
```

Terraform should handle:

- VM creation
- CPU
- RAM
- disk
- network device
- Proxmox metadata
- cloud-init seed configuration

Cloud-init should handle:

- initial user
- initial SSH key
- initial network config
- hostname
- optional first-boot package update

Ansible should later handle:

- package management
- SSH hardening
- services
- Docker
- monitoring agents
- application configuration
- recurring configuration changes
- ongoing OS state

---

## 45. Important Cloud-Init Behavior

Cloud-init is primarily an initialization system.

It is not intended to continuously enforce guest configuration.

If Terraform changes cloud-init data after a VM has already initialized, Proxmox can update the cloud-init seed, but the guest may not automatically re-run all cloud-init modules.

This is another reason to use Ansible for ongoing configuration changes.

---

## 46. GitLab CI/CD Workflow Notes

Typical flow:

```text
git push
    |
    v
GitLab Runner
    |
    v
terraform init
    |
    v
terraform plan
    |
    v
terraform apply
```

To trigger a pipeline without file changes:

```bash
git commit --allow-empty -m "chore: trigger pipeline"
git push
```

or:

```bash
git commit --allow-empty -m "chore: trigger pipeline"
git push origin main
```

This method was used for the final drift validation.

---

## 47. Final Terraform Validation

After all changes and fixes, an empty commit triggered a final plan.

Terraform refreshed:

```text
20002 alpine-tf-test
20003 alpine-direct-test
20004 debian-direct-test
20005 rocky-direct-test
```

Final output:

```text
No changes. Your infrastructure matches the configuration.

Terraform has compared your real infrastructure against your configuration
and found no differences, so no changes are needed.
```

The pipeline succeeded.

This was the final proof that the module and deployed infrastructure were in sync.

---

## 48. Errors and Fixes Summary

| Problem | Root Cause | Fix |
|---|---|---|
| Terraform snippet upload failed over SSH | Provider file upload required SSH but only API token was configured | Removed custom snippet approach |
| Alpine custom user produced doas error | Alpine image hardcoded `permit nopass alpine` | Use `alpine` default user or customize image |
| Alpine cloud-init upgrade failed | `apk upgrade --update-cache --available` returned exit code 99 | Set `cloud_init_upgrade = false` |
| Cloud-init reports deprecated `user` | Proxmox generates old string-form `user:` field | Accept warning for now or use custom/pre-baked image later |
| Rocky image apply failed with disk shrink error | Rocky image virtual disk was 10 GiB but Terraform requested 5 GB | Set disk size to 10 GB or larger |
| Rocky resource became tainted | Previous VM creation failed partway through | Recreate VM |
| Rocky 10 rebooted after GRUB | Host CPU does not meet Rocky 10 x86-64-v3 baseline | Use Rocky 9 on this host |
| CPU type could not be overridden per VM | CPU model was hardcoded in module | Add `cpu_type` variable |
| Rocky cloud-init status gave permission error | Normal user could not read `/run/cloud-init/cloud.cfg` | Run command with `sudo` |
| Terraform image change appeared as in-place update | `import_from` diff alone did not force replacement | Delete/recreate disposable test VM cleanly |

---

## 49. Security Notes

### API Credentials

Keep the Proxmox API token secret in GitLab CI/CD variables.

Do not commit it into Terraform source, `.tfvars`, CI files, README files, or documentation unless it is only a secure secret reference.

### Passwords

Any password exposed in terminal output, screenshots, GitLab logs, or chat logs should be treated as compromised and rotated.

### SSH

Public SSH keys are safe to store in Terraform configuration.

Private keys must not be committed.

---

## 50. Recommended Final Module Philosophy

Keep the shared module generic.

Do not put distribution-specific logic directly into the shared module unless it is truly universal.

Use per-VM overrides instead.

Example:

```hcl
# Alpine
cloud_init_upgrade = false

# Debian
cloud_init_upgrade = true

# Rocky
cloud_init_upgrade = true
cpu_type           = "host"
```

This keeps the shared module reusable and predictable.

---

## 51. Recommended Future Workflow for New Distributions

1. Download the image to `/var/lib/vz/import/`.
2. Run `qemu-img info` and record the virtual size.
3. Check CPU requirements for newer distributions.
4. Create a disposable Terraform VM with a unique VM ID and test IP.
5. Run `terraform plan` and verify only intended changes.
6. Apply through GitLab CI.
7. Test SSH access.
8. Wait for cloud-init with `cloud-init status --wait` or `sudo cloud-init status --wait`.
9. Inspect `cloud-init status --long`.
10. Finish with another Terraform plan and expect no changes.

---

## 52. Current Known-Good Profiles

### Alpine 3.24

```hcl
cloud_init_enabled = true
cloud_init_upgrade = false
cloud_init_user    = "alpine"
```

Image:

```text
alpine-3.24.2-x86_64-cloudinit-r0.qcow2
```

### Debian 13

```hcl
cloud_init_enabled = true
cloud_init_upgrade = true
cloud_init_user    = "ops"
```

Image:

```text
debian-13-generic-amd64.qcow2
```

### Rocky Linux 9

```hcl
cloud_init_enabled = true
cloud_init_upgrade = true
cloud_init_user    = "ops"
cpu_type           = "host"
disk_size_gb       = 10
```

Image:

```text
Rocky-9-GenericCloud.latest.x86_64.qcow2
```

---

## 53. Current Known-Incompatible Profile

### Rocky Linux 10

Image:

```text
Rocky-10-GenericCloud.latest.x86_64.qcow2
```

Current Proxmox host CPU:

```text
<older low-power embedded CPU, x86-64-v2 only>
```

Observed result:

```text
GRUB loads
kernel begins
VM resets/reboots
```

Root cause:

```text
Rocky 10 requires x86-64-v3
current CPU does not meet x86-64-v3
```

Use Rocky 9 on this host instead.

---

## 54. Important Lessons Learned

1. A QCOW2 file's compressed file size is not its VM disk size.
2. Always check `virtual size` before choosing `disk_size_gb`.
3. Cloud-init behavior is not identical across Linux distributions.
4. Distribution cloud images can contain opinionated default-user configuration.
5. Package-upgrade behavior should remain configurable.
6. CPU model should be configurable per VM.
7. Newer operating systems may require newer x86-64 CPU baselines.
8. Terraform manages Proxmox infrastructure state, not arbitrary guest OS state.
9. Cloud-init is bootstrap tooling, not a replacement for Ansible.
10. A final no-change Terraform plan is an important validation step.
11. Failed Terraform creates can leave tainted or partially created resources.
12. Direct root-disk image changes should be treated carefully; clean recreation is often safer for disposable VMs.
13. Proxmox basic cloud-init currently generates deprecated cloud-init user syntax, but it still works with the tested cloud-init versions.
14. Pre-baked cloud images are a reasonable solution when distro-specific cloud-init defaults need modification without introducing custom snippet management.

---

## 55. Final Architecture

```text
Git Repository
      |
      v
GitLab CI/CD
      |
      v
GitLab Runner
      |
      v
Terraform
      |
      +-----------------------------+
      |                             |
      v                             v
Proxmox API                    GitLab HTTP State
      |
      v
Reusable VM Module
      |
      +-------------------------------+
      |               |               |
      v               v               v
Template Clone   Cloud-Init Clone   Direct QCOW2
                                      |
                                      v
                               Proxmox VM Disk
                                      |
                                      v
                                Cloud-Init Seed
                                      |
                    +-----------------+-----------------+
                    |                 |                 |
                    v                 v                 v
                  User             SSH Key          Networking
                                      |
                                      v
                                  Guest OS
                                      |
                                      v
                                  Ansible
                              (future phase)
```

---

## 56. Project Completion State

The Proxmox + Terraform + cloud-init objective is complete.

Validated deployment paths:

```text
Normal Proxmox template clone
Cloud-init template clone
Direct QCOW2 cloud-image deployment
```

Validated operating systems:

```text
Alpine Linux 3.24
Debian 13
Rocky Linux 9
```

Confirmed compatibility limitation:

```text
Rocky Linux 10 incompatible with the current host CPU
```

Final Terraform result:

```text
No changes. Your infrastructure matches the configuration.
```

The next logical phase is configuration management with Ansible.

---

## 57. Quick Reference

### Check QCOW2

```bash
qemu-img info /var/lib/vz/import/<image>.qcow2
```

### Check VM pending/current config

```bash
qm pending <vmid>
```

### Destroy disposable VM manually

```bash
qm destroy <vmid> --purge 1
```

### Check Proxmox VM activity

```bash
journalctl --since "15 minutes ago" | grep -Ei "<vmid>.*(start|stop|shutdown|reboot|reset)|qmeventd.*<vmid>"
```

### Check cloud-init

```bash
cloud-init status --wait
cloud-init status --long
```

Rocky may require:

```bash
sudo cloud-init status --wait
sudo cloud-init status --long
```

### Check cloud-init version

```bash
cloud-init --version
```

### Check CPU

```bash
lscpu | grep -E "Model name|Flags"
```

### Check x86-64 capability level

```bash
/lib64/ld-linux-x86-64.so.2 --help | grep x86-64
```

### Trigger GitLab pipeline with empty commit

```bash
git commit --allow-empty -m "chore: trigger pipeline"
git push
```

---

## 58. Final Recommended Operational Rules

1. Keep the shared Terraform module distribution-neutral.
2. Put distro-specific values in individual VM module calls.
3. Check QCOW2 virtual size before every new image deployment.
4. Test every new distro/image on a disposable VM first.
5. Keep `cloud_init_upgrade` configurable.
6. Keep `cpu_type` configurable.
7. Prefer basic Proxmox cloud-init unless custom user-data is genuinely necessary.
8. Use pre-baked images when distro-specific cloud-init defaults need modification.
9. Use Ansible for long-term guest configuration.
10. Always finish major infrastructure changes with a clean Terraform plan.
