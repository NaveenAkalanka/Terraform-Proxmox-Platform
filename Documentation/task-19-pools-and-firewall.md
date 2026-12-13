# Task 19: Proxmox Platform Resources (Pools and Firewall)

**Status:** ✅ Done
**Scope:** `environments/mgmt/vms/_pools.tf` (pools), `modules/lxc` and `modules/vm` (automatic pool membership, guest firewall), `environments/dev/vms/import-vm.tf`, new stack `environments/mgmt/firewall`, `.gitattributes`, `.gitlab-ci.yml`
**Goal:** Group every instance in a pool per environment, and manage the Proxmox firewall through code.

---

## Summary

| Part | Result |
|---|---|
| Pools | 4 pools (`dev`, `stage`, `prod`, `mgmt`) from one `for_each` map in `mgmt/vms` |
| Membership | Automatic: the environment tag picks the pool, for LXCs, module VMs and Import-VM. No hand-written pool names. |
| VM module | `tags` now required, exactly one environment tag (validated), like the LXC module |
| Line endings | `.gitattributes` forces LF: a CRLF checkout had made Terraform want to replace the snippet |
| Host check | A stale host name entry would have made Proxmox's automatic host rule too narrow. Found with a read-only check and fixed before enabling anything. |
| Firewall stack | New `mgmt/firewall` stack, own state (`mgmt-firewall`) and CI jobs |
| Datacenter | Firewall on, `policy_in/out ACCEPT`, `ebtables` on. Host and guests unaffected. |
| Rules | `admins` IP set (a few named management machines) and `base` group (SSH from admins, ping from LAN) |
| LXC module | Optional guest firewall: `firewall_enabled` (default `false`), `security_groups`; safe create order; precondition against lockout |
| Provider defaults | 3 provider defaults differ from Proxmox (`input_policy`, `ebtables`, `radv`). All written explicitly. |
| Proof | A temporary test container: admins in, everything else blocked from SSH, ping ok. Removed afterwards. |
| Rollout | Dev-App-01 (118) and staging-web-01 (319) behind `base`. Promoted to prod (no changes there). Rest: `runbook-guest-firewall.md`. |

**Done when:**
- [x] Each environment's instances are grouped in their own pool
- [x] At least one firewall rule set is managed by Terraform (datacenter options, `admins`, `base`, two containers)

---

## Important Concepts

### Pools

A pool is a folder in Proxmox for VMs and containers (and storage). It doesn't change how they run. It groups them in the UI and lets permissions be given per pool ("this user may manage `dev` only").

Analogy: coloured folders in a filing cabinet. The documents don't change, but you can find them, and hand someone the key to one colour.

**Decision:** one pool per environment, the same names as the environment tags. Separately manageable, like the environments themselves.

### Membership follows the tag

The module reads the instance's environment tag and joins the matching pool:

```hcl
env_pool = one([for t in var.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)])
```

Validation guarantees exactly one environment tag, so `one()` always gets exactly one value.

Why not a `pool` variable: a hand-typed pool name can disagree with the tag (a `dev` VM in the `prod` pool). One source of truth, no way to get it wrong.

### `proxmox_pool_membership` (not the `pool_id` attribute)

The VM/CT resources have a `pool_id` attribute, but it's deprecated, and changing it can force a **replacement** of the instance. The separate membership resource only adds or removes the link. The provider renamed it during the task (`proxmox_virtual_environment_pool_membership` → `proxmox_pool_membership`): the deprecation warning showed it, and the new name was used from the start.

### Implicit dependencies and cross-stack dependencies

Inside one stack, a **reference** creates an order: `vm_id = proxmox_virtual_environment_container.this.vm_id` makes Terraform create the container first, then the membership. On destroy, the reverse.

Across stacks, there's no such link. The pools live in `mgmt-vms`, the containers in other stacks. Each stack is a separate run that can't see the others' resources, so the name is passed as plain text, and **you** make sure the owning stack is applied first.

Analogy: two offices with their own filing cabinets. Inside one office, "see folder B" works. From the other office, you can only write down the folder's name.

### Line endings (CRLF vs LF)

Windows Git (`core.autocrlf=true`) checked files out with CRLF. Terraform reads the snippet's content as it is on disk, so the local plan saw different bytes than the pipeline (LF) and wanted to **replace** the snippet. `.gitattributes` forces LF for `.tf`, `.yaml`, `.md` and others, on every machine.

The warning `CRLF will be replaced by LF the next time Git touches it` is `.gitattributes` working: VS Code saved with CRLF, Git stores LF.

### The three firewall switches

| Switch | Where | Default here |
|---|---|---|
| 1. Datacenter | `cluster.fw` `[OPTIONS] enable` | on (this task) |
| 2. Guest option | `<vmid>.fw` `[OPTIONS] enable` | off, unless the container opts in |
| 3. NIC flag | `net0 ... firewall=1` | on for 9 of 10 containers (module default `true`) |

A guest is filtered only when all three are on. NIC flag on + guest option off: the plumbing exists, no rules are loaded, nothing is filtered.

Analogy: every door has a card reader installed (NIC flag) and a power switch (guest option). The building's main switch (datacenter) is on. A reader only checks cards when its own power is on, and its factory setting is "refuse everyone".

That factory setting is the danger: a guest's default `policy_in` is **DROP**. Ticking *Firewall → Options → Firewall: Yes* on a service in the web UI, with no rules, would cut it off completely. So switch #2 lives in code, deliberately.

### Proxmox's automatic host rule (localnet)

With the datacenter firewall on, Proxmox auto-allows host SSH (22) and web UI (8006) from its **local network**. It works that out from what its own hostname resolves to. If the hostname resolves to an address that isn't on any interface (for example after a network change), Proxmox falls back to `127.0.0.0/8`: only the host itself. With `policy_in DROP`, every admin machine and Terraform would be cut off from the host.

Analogy: the keycard system lists your office under your old address. The day the doors go live, your card doesn't work.

Check before any host-level firewall change: `pve-firewall localnet` must show the real LAN.

### Provider defaults are not Proxmox defaults

| Setting | Provider default | Proxmox default | Written as | Why it matters |
|---|---|---|---|---|
| `input_policy` (datacenter) | `DROP` | `ACCEPT` | `"ACCEPT"` | `enabled = true` alone would drop all host traffic localnet doesn't cover |
| `ebtables` (datacenter) | `false` | `true` | `true` | MAC spoofing protection for guests depends on it |
| `radv` (guest) | `true` | `false` | `false` | Lets a container announce itself as an IPv6 router (man in the middle) |

Lesson: when the plan shows a value you didn't write, find out what it does. Write important settings explicitly, even when they match today.

Analogy: you hired a guard and said "start Monday". His manual says "when unsure, refuse entry". Give him his instructions in writing.

### IP sets and security groups

- **IP set:** a named list of addresses (`admins`), used in rules as `+admins`. Write each address once.
- **Security group:** a named list of rules (`base`) that any guest can join. Change the group, every member follows.

Analogy: instead of writing the same guest list on every door, you print one list called "staff" and pin it on each door that should use it.

The rule refers to the IP set with a **reference** (`"+${proxmox_virtual_environment_firewall_ipset.admins.name}"`), not typed text: Terraform then creates the set before the group. Typed `"+admins"` has no link, and Proxmox would reject a rule pointing to a set that doesn't exist yet. The apply log showed the order: `ipset.admins: Creation complete`, then `security_group.base: Creating...`.

### Who's in `admins`, and who isn't

Only a few named management machines, not the whole LAN: a stolen phone or a smart TV on the Wi-Fi can't even reach the SSH door. The CI runner is deliberately **not** in the set: it runs whatever code is in the pipeline, and Terraform talks to the Proxmox API, not SSH into guests.

### Safe order for a guest firewall

```
create:   container → rules → options (switch on)
destroy:  options (switch off) → rules → container
```

`depends_on` on the options resource sets this order (there's no reference between them). The firewall is never on with zero rules, so a container is never locked out mid-change, also when it stays and only opts out. The plan lists resources alphabetically; the apply log shows the real order.

### Connection tracking

The firewall's first rule accepts packets belonging to connections that are already established. Only **new** connections are checked. An SSH session that's open when the firewall turns on keeps going.

Analogy: the guard checks badges at the door. People already in the meeting room aren't marched out when his shift starts.

### Silent failures beat loud ones (in the bad way)

In CI, `TF_STATE_NAME` **overrides** the backend address in `_backend.tf` (`-backend-config="address=.../${TF_STATE_NAME}"`). A typo doesn't fail the job: GitLab creates a new empty state and the plan says "create everything", looking perfectly normal.

Analogy: a courier sent to "24 Main St" instead of "42" doesn't come back with an error. He delivers to the wrong house, and that house says thanks.

---

## Scenario Reference

| Situation | What happens | Fix / rule |
|---|---|---|
| Instance tagged `dev` | Joins pool `dev` automatically | Change the tag = change the pool |
| Instance with two env tags, or none | Plan fails (validation) | Exactly one of `dev`, `mgmt`, `prod`, `stage` |
| Datacenter firewall on, `input_policy` not written | Provider sends `DROP` | Always write it |
| Stale `/etc/hosts` | Localnet = `127.0.0.0/8`, host lockout | `pve-firewall localnet` before enabling |
| NIC flag on, guest option off | Not filtered | Both needed |
| Guest option on in the UI, no rules | Everything incoming dropped | Switch #2 only in code; module precondition |
| `firewall_enabled = true`, no groups | Plan fails (precondition) | At least one group |
| Container joins a group that doesn't exist | Container apply fails | Apply `mgmt-firewall` first |
| Typo in a group name (`"bsae"`) | Passes validation, fails at apply | Cross-stack: names aren't checked at plan time |
| A test passes through an unexpected path | The result is right for the wrong reason | Check the path (`tracert -d`, TTL), not just the result |
| Open SSH session when the firewall turns on | Keeps going | Conntrack: only new connections checked |
| Host reboots | Firewall comes back on | Verified |
| Container with `on_boot = false` after a reboot | Stopped; next plan wants `started = false -> true` (drift) | Expected |

---

## Implementation

### Part A: Pools

**`environments/mgmt/vms/_pools.tf`** (shape of the file; the description wording in the repo may differ):

```hcl
locals {
  pools = {
    dev   = "Development instances"
    stage = "Staging instances"
    prod  = "Production instances"
    mgmt  = "Management and shared services"
  }
}

# pool_id = the environment tag. Modules join the pool whose name matches
# the instance's environment tag.
resource "proxmox_virtual_environment_pool" "env" {
  for_each = local.pools

  pool_id = each.key
  comment = each.value
}

output "pools" {
  value = keys(proxmox_virtual_environment_pool.env)
}
```

**`modules/lxc/main.tf`** (locals and end of file) and **`modules/vm/main.tf`** (same, with `proxmox_virtual_environment_vm.this.vm_id`):

```hcl
locals {
  env_pool = one([for t in var.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)])
}

resource "proxmox_pool_membership" "this" {
  pool_id = local.env_pool
  vm_id   = proxmox_virtual_environment_container.this.vm_id
}
```

**`modules/vm/variables.tf`:** `tags` replaced (old block had `default = ["terraform"]`):

```hcl
variable "tags" {
  type        = list(string)
  description = "VM tags. Must include exactly one environment tag (dev, mgmt, prod, stage); it also picks the VM's pool."
  validation {
    condition     = try(length([for t in var.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)]), 0) == 1
    error_message = "tags must contain exactly one environment tag: dev, mgmt, prod or stage."
  }
}
```

The VM module had no users, so no stack plan ever parsed it. A **plan-only test** (a temporary module block, never committed) caught a duplicate `variable "tags"` (the new block had been appended instead of replacing the old one).

**`environments/dev/vms/import-vm.tf`** (not a module VM, so its own membership):

```hcl
resource "proxmox_pool_membership" "import_vm" {
  pool_id = one([for t in proxmox_virtual_environment_vm.import_vm.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)])
  vm_id   = proxmox_virtual_environment_vm.import_vm.vm_id
}
```

All memberships verified in Proxmox (dev, mgmt, staging, prod). VM module change promoted to staging and prod (`0ce95d2`).

**`.gitattributes`** (`0ee371b`):

```
*.tf text eol=lf
*.tfvars text eol=lf
*.hcl text eol=lf
*.sh text eol=lf
*.yml text eol=lf
*.yaml text eol=lf
*.md text eol=lf
```

Existing files renormalised with `git rm --cached -r -q .` and `git reset --hard`.

### Part B: Firewall

#### Host check (before anything was enabled)

`hostname --ip-address` and `pve-firewall localnet` checked, a stale entry corrected, and both checks repeated. Starting point: firewall disabled, no rule files. Nothing to import.

#### `environments/mgmt/firewall` stack

Copied from `mgmt/lxc`: `_backend.tf` (state `mgmt-firewall`), `_provider.tf` (no `lxc_password`), `_versions.tf`, `.terraform.lock.hcl` (bpg/proxmox 0.115.0). CI: `validate-`, `plan-`, `apply-mgmt-firewall` copied from the `mgmt-lxc` jobs (`TF_STATE_NAME: mgmt-firewall`, apply `when: manual`, `only: main`).

**`datacenter.tf`:**

```hcl
resource "proxmox_virtual_environment_cluster_firewall" "datacenter" {
  enabled = true

  # Explicit on purpose: the provider default for input_policy is DROP.
  # ACCEPT keeps the host fully reachable while we build rules.
  input_policy  = "ACCEPT"
  output_policy = "ACCEPT"

  # Explicit on purpose: the provider default is false, Proxmox's is true.
  # Needed for MAC spoofing protection on guests with their firewall on.
  ebtables = true
}
```

`forward_policy = "ACCEPT"` comes from the provider default (routed/SDN traffic only, not used).

**`ipsets.tf`:** the `admins` set, one `cidr` block per management machine (see the file).

**`security-groups.tf`:**

```hcl
resource "proxmox_virtual_environment_cluster_firewall_security_group" "base" {
  name    = "base"
  comment = "Managed by Terraform: SSH from admins, ping from LAN"

  rule {
    type    = "in"
    action  = "ACCEPT"
    proto   = "tcp"
    dport   = "22"
    source  = "+${proxmox_virtual_environment_firewall_ipset.admins.name}"
    comment = "SSH from admins"
  }

  rule {
    type    = "in"
    action  = "ACCEPT"
    macro   = "Ping"
    source  = "10.20.30.0/24"
    comment = "Ping from LAN"
  }
}
```

Resulting `/etc/pve/firewall/cluster.fw`:

```
[OPTIONS]
policy_in: ACCEPT
policy_forward: ACCEPT
policy_out: ACCEPT
enable: 1
ebtables: 1

[IPSET admins] # Managed by Terraform: machines allowed to SSH into guests
<one line per management machine>

[group base] # Managed by Terraform: SSH from admins, ping from LAN
IN ACCEPT -source +admins -p tcp -dport 22 # SSH from admins
IN Ping(ACCEPT) -source 10.20.30.0/24 # Ping from LAN
```

No deprecation warnings on any of the four firewall resource types in 0.115.0.

#### LXC module: optional guest firewall

**`modules/lxc/variables.tf`** (added):

```hcl
variable "firewall_enabled" {
  type        = bool
  description = "Turn on the container's own firewall (switch #2). Incoming traffic is DROPPED unless a security group allows it."
  default     = false
}

variable "security_groups" {
  type        = list(string)
  description = "Datacenter security groups this container joins, e.g. [\"base\"]. Owned by the mgmt/firewall stack."
  default     = []

  validation {
    condition     = alltrue([for g in var.security_groups : can(regex("^[a-z][a-z0-9-]*$", g))])
    error_message = "security group names are lowercase letters, digits and '-', starting with a letter."
  }
}
```

**`modules/lxc/main.tf`** (end of file):

```hcl
resource "proxmox_virtual_environment_firewall_rules" "this" {
  count = var.firewall_enabled ? 1 : 0

  node_name    = var.node_name
  container_id = proxmox_virtual_environment_container.this.vm_id

  dynamic "rule" {
    for_each = var.security_groups
    content {
      security_group = rule.value
      comment        = "Managed by Terraform"
    }
  }
}

resource "proxmox_virtual_environment_firewall_options" "this" {
  count = var.firewall_enabled ? 1 : 0

  node_name    = var.node_name
  container_id = proxmox_virtual_environment_container.this.vm_id

  enabled       = true
  input_policy  = "DROP"
  output_policy = "ACCEPT"
  macfilter     = true                     # MAC spoofing protection (needs datacenter ebtables)
  dhcp          = var.ip_address == "dhcp" # let DHCP replies in, only if the container uses DHCP
  radv          = false                    # never let a container announce itself as an IPv6 router (provider default: true)

  depends_on = [proxmox_virtual_environment_firewall_rules.this]

  lifecycle {
    precondition {
      condition     = var.firewall && length(var.security_groups) > 0
      error_message = "firewall_enabled needs firewall = true (NIC flag) and at least one security group, or the container would drop all traffic."
    }
  }
}
```

With the default `false`: `No changes` in all four LXC stacks.

**A container opts in** (below its `firewall = true` line):

```hcl
  firewall_enabled = true
  security_groups  = ["base"]
```

Resulting `<vmid>.fw`:

```
[OPTIONS]
enable: 1
policy_in: DROP
policy_out: ACCEPT
macfilter: 1
radv: 0
dhcp: 0
ndp: 0
ipfilter: 0
log_level_in: nolog
log_level_out: nolog

[RULES]
GROUP base # Managed by Terraform
```

#### Inventory and tests

Before the rollout, the listening ports of every container were recorded, so each security group allows only what a service really uses. A temporary test container then proved the rules from each kind of source (admin machine allowed, everything else refused for SSH, ping allowed) and was removed through code. Apply order: container → `firewall_rules` → `firewall_options`; destroy in reverse.

#### Promotion

staging-web-01's edit on `main`, then main → staging (merge), staging → prod (fast-forward `5d3a94a..fe18fa8`, `diff staging prod` empty). Prod plans (`prod-lxc`, `prod-vms`): `No changes`. Nothing applied in prod.

#### Commits on main (Part B)

| Commit | Change |
|---|---|
| `22d11de` | `feat(mgmt-firewall): new stack owning the datacenter firewall (enabled, policies ACCEPT)` |
| | `feat(mgmt-firewall): enable ebtables explicitly (provider default differs from Proxmox)` |
| | `feat(mgmt-firewall): admins IP set and base security group (SSH from admins, ping from LAN)` |
| | `feat(lxc-module): optional guest firewall (firewall_enabled, security_groups), off by default` |
| | `feat(lxc-module): radv off on guest firewalls; temporary Fw-Test container for Task 19` |
| | `feat(dev-lxc): Dev-App-01 joins base security group (guest firewall on)` |
| | `feat(staging-lxc): staging-web-01 joins base security group (guest firewall on)` |
| | `chore(dev-lxc): remove temporary Fw-Test container (Task 19 firewall test done)` |

The Fw-Test deletion reaches `staging` and `prod` at the next promotion (a file those pipelines never read).

### Templates and runbook

| File | Use |
|---|---|
| `Documentation/Templates/security-groups.template` | Ready-made groups for other services |
| `Documentation/Templates/ipsets.template` | Add a machine to `admins`, or a new set |
| `Documentation/Templates/lxc/lxc-pet.template`, `Documentation/Templates/lxc/lxc-cattle-group.template` | Optional `firewall_enabled` / `security_groups` lines |
| `runbook-guest-firewall.md` | Rollout checklist |

---

## Side Work

- After a host reboot, a container with `on_boot = false` stayed stopped, so the next plan showed `started = false -> true`. The firewall came back on by itself.
- VS Code: set new files to LF (status bar) and tick *Files: Insert Final Newline*, to stop CRLF warnings and `\ No newline at end of file` in diffs.

---

## Mistakes and Lessons

| What happened | Lesson |
|---|---|
| Local plan wanted to replace the snippet | CRLF checkout on Windows. `.gitattributes` forces LF everywhere. |
| `.gitattributes` commit swept in docs and `_pools.tf` | `git reset --soft HEAD~1`, `git restore --staged .`, separate commits. Check `git status` before every commit. |
| Duplicate `variable "tags"` in the VM module | Appended instead of replaced. A module with no users is never parsed by a stack plan: test it with a temporary module block. |
| Stale host name entry | Would have locked out the host. A read-only check (`pve-firewall localnet`) before switching anything on found it. |
| Three provider defaults differ from Proxmox | Read every value in a plan you didn't write. Write important settings explicitly. |
| `fmt -check` failed after adding `ebtables` | Two blank lines, no final newline. `terraform fmt`, then `git diff` before committing. |
| Ran the host test inside the runner | `pct` didn't exist there. Always check the prompt (`root@pve-node-01` vs `root@gitlab-runner-01`); add `hostname` to test scripts. |
| A PC test took an unexpected network path | A test can pass for the wrong reason: check the path (`tracert -d`, TTL), not just the result. |
| Typo-proof state names | `TF_STATE_NAME` in CI and `_backend.tf` must match, or CI silently works on another state. |
