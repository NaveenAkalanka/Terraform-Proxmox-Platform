# Task 16: Data Sources and Functions

**Status:** ✅ Done
**Scope:** `environments/dev/vms` (`_lookups.tf` kept, a temporary test VM built and removed)
**Goal:** Let Terraform look things up in Proxmox instead of typing IDs by hand, and know the built-in functions well enough to use them.

---

## Summary

| Part | What happened | Result |
|---|---|---|
| Inventory | Searched for hardcoded node, datastore, template IDs | No stack uses the VM module. LXC template lines are deliberate pins. |
| Lookup | `data "proxmox_virtual_environment_vms"` finds the template by name | `alpine_template_id = 20001` |
| Safety | `postcondition` on the lookup | 0 or 2+ matches stop the plan with a clear message |
| Proof | Test VM `Lookup-Test` (8811) cloned with `template_id = local.alpine_template_id` | Built, cloud-init worked, SSH login OK, then removed |
| Templates | `templates/vm-template-lookup.tf`, `templates/vm-cloud-init-clone.tf` | Ready for future VMs |

**Done when:**
- [x] At least one hardcoded ID is replaced with a data source lookup (VM template, by name)
- [x] You've used `terraform console` to test expressions (Task 14)

---

## Important Concepts

### Resource vs data source vs local vs output

| Piece | Job | Changes anything? |
|---|---|---|
| `resource` / `module` | **Build** and manage something | Yes |
| `data` | **Ask** Proxmox about something that already exists | Never |
| `locals` | **Nicknames**: write a value once, reuse it | No |
| `output` | **Show** a value on the receipt (saved in state) | No |

### Why look things up

A VMID is just a number Proxmox handed out. It says nothing about **what** the thing is, and it changes when the thing is rebuilt.

Analogy: a saved **phone number** works until your friend changes numbers. Then it calls nobody, or a stranger. Their **name** still works if you look it up every time.

With a hardcoded template ID and a rebuilt template:
- Existing full clones aren't affected (a full clone has no link to the template).
- New VMs either **fail** (the old ID no longer exists) or, worse, **clone the wrong machine** if the old ID was reused.

This lab had the problem already: Task 05's Ubuntu template (**20000**) no longer exists, and Task 10's examples still say `template_id = 20000`.

With a lookup: **you maintain names, Terraform finds the numbers.**

### How the lookup works during plan

```hcl
data "proxmox_virtual_environment_vms" "alpine_template" {
  node_name = "pve-node-01"
  filter {
    name   = "template"
    values = [true]
  }
  filter {
    name   = "name"
    values = [local.alpine_template_name]
  }
}
```

| Step | Terraform does | Result in this lab |
|---|---|---|
| 1 | Asks Proxmox for the VMs on pve-node-01 | 310 Lab-Test-01, 20001 alpine-3.24-cloud-template, 20010 Import-VM |
| 2 | Filter: templates only | 20001 |
| 3 | Filter: exact name | 20001 |
| 4 | `postcondition`: exactly one? | yes, continue (0 or 2+: stop) |
| 5 | `one(...)`: take the single value | **20001** |

Analogy: asking a receptionist "which room is the Alpine meeting in?" every time, instead of memorising a room number.

In the plan output, a lookup shows as `data.<type>.<name>: Reading...` / `Read complete`. It never appears in `add / change / destroy`. The `[id=...]` on the read line is an internal label, not the template's VMID.

### The two locals in `_lookups.tf`

| Local | Holds | Why |
|---|---|---|
| `alpine_template_name` | The name to search for | Used in the filter **and** the error message. Typed once, so they can't disagree. Next template: change only this line. |
| `alpine_template_id` | The answer | A short nickname for `one(data.proxmox_virtual_environment_vms.alpine_template.vms[*].vm_id)` |

A VM then says `template_id = local.alpine_template_id`.

### Choosing the lookup key

| Key | Switching to `alpine-3.25-cloud-template` |
|---|---|
| **Exact name** (chosen) | Edit one line in code. The switch is a reviewed commit, and the plan shows it. |
| Name pattern (regex) | Matches both versions, returning 2 results and needing extra code to pick one |
| Tag (e.g. `template-current`) | Move the tag in Proxmox. Convenient, but the change happens outside Git. |

The template has no tags (`qm config 20001`: `name`, `template: 1`), which also points to the name.

### `postcondition`: validation for lookup results

```hcl
  lifecycle {
    postcondition {
      condition     = length(self.vms) == 1
      error_message = "Expected exactly one template named ${local.alpine_template_name}, found ${length(self.vms)}."
    }
  }
```

| Without it | With it |
|---|---|
| 0 matches → `vms = []` → `one([])` = `null` → `template_id = null` reaches the VM module, which fails later with a provider error (or, in a module that treats null as "don't clone", builds an empty VM) | Plan stops: `Resource postcondition failed ... found 0` |

`self` means "this data source's own result". Validation checks **inputs**; a postcondition checks **results**.

Test result with a fake name:

```
Error: Resource postcondition failed
  self.vms is empty list of object
Expected exactly one template named alpine-9.99-cloud-template, found 0.
```

The first version typed the name in both the filter and the message, so the error named the wrong template. That's why the name lives in a local.

### When a lookup is the wrong tool

A lookup follows changes automatically. That's right for **finding** something to build **new** things from. It's wrong for anything that must **stay put** once built.

| Value | Lookup? | Why |
|---|---|---|
| VM template for **new** VMs | ✅ | Should follow the current template |
| LXC `template_file_id` for existing pets | ❌ keep the pinned string | Changing an LXC's template forces Proxmox to **rebuild the container**. A "latest template" lookup would one day plan `-/+` for every pet. |
| Import-VM settings | ❌ | Generated to mirror reality (Task 11) |

The repeated `template_file_id` line in each LXC instance is therefore a deliberate **pin**, unlike the redundant `network_bridge` lines removed in Task 14.

**Open question:** when a template is switched, existing VMs see a new `template_id` in their `clone` block. Whether the provider then plans a replacement wasn't tested. Read the plan the first time it happens.

### The VM module's switches

```hcl
dynamic "clone" {
  for_each = var.direct_image_enabled ? [] : [1]
  content {
    vm_id = var.template_id
    full  = true
  }
}
```

A dynamic block used as an on/off switch (`[1]` = one block, `[]` = none), the nested-block version of `count = x ? 1 : 0`. Clone mode is chosen by `direct_image_enabled = false`, not by whether `template_id` is set. `full = true` means full clones, which keep no link to the template.

### Built-in functions used in Tasks 14 to 16

| Function | What it does | Used for |
|---|---|---|
| `cidrhost(net, n)` | nth address of a network | Calculated LXC gateway |
| `coalesce(a, b)` | First non-null value | Gateway override |
| `can(expr)` | `true` if it works, `false` if it would crash | Validation (IP, hostname, gateway) |
| `try(expr, fallback)` | Value, or fallback on error | `container_id` and tag rules |
| `regex(pattern, text)` | Text pattern match | Hostname and node name rules |
| `length(x)` | Number of items | Tag rule, postcondition |
| `contains(list, x)` | Is `x` in the list | Environment tag rule |
| `one(list)` | The single item, `null` if empty, error if 2+ | Template lookup |
| `toset(list)` | List to set for `for_each` | count/for_each lab |
| `merge(a, b)` | Combine maps | Pets + cattle outputs |
| `cond ? a : b` | If / else | DHCP gateway, clone on/off |
| `[for k, v in x : ...]` / `{ for ... : k => v }` | Build a list / map from another | Tag rule, automatic outputs |
| `x[*].attr` | Take `attr` from every item | `vms[*].vm_id` |

Test expressions in `terraform console` from an empty folder before using them (Task 14).

---

## Scenario Reference

| Scenario | What happens / correct action |
|---|---|
| Template rebuilt with a new VMID | Nothing to change if the name is the same. The lookup finds the new ID. Read the plan for existing VMs. |
| New template version (new name) | Change `alpine_template_name` only. Read the plan. |
| Template renamed or deleted | Plan stops: postcondition `found 0` |
| Two templates with the same name | Plan stops: postcondition `found 2` |
| Lookup shows `Reading...` in plan | Normal: Terraform asked Proxmox live |
| `Module not installed` after adding a VM | New module block: `terraform init` |
| SSH: "authenticity of host can't be established" | First connection to a new machine. Normal. |
| SSH: "REMOTE HOST IDENTIFICATION HAS CHANGED" after rebuilding a VM on the same IP | Expected after a rebuild: `ssh-keygen -R <ip>`. If you didn't rebuild anything, stop and investigate. |
| `qm config <TEMPLATE-VMID>` gives a bash syntax error | `<...>` was a placeholder. Bash reads `<` as input redirection. |

---

## Implementation

### Inventory

```powershell
Select-String -Path modules\*\*.tf, environments\*\*\*.tf `
  -Pattern '^\s*(template_id|template_file_id|direct_image_id|datastore_id|node_name)\s*=|default\s*=\s*"(pve-node-01|local-lvm|local:)'
Select-String -Path environments\*\vms\*.tf -Pattern 'modules/vm'
```

Findings:
- `modules/vm` isn't used by any stack. Template IDs only matter for future VMs.
- 5 LXC instances repeat the module's `template_file_id`. Kept as pins.
- `import-vm.tf` hardcodes node and datastores. Left alone (generated).
- `pve-node-01` and `local-lvm` are module defaults. Single node, single datastore, so a lookup adds nothing yet.

### `environments/dev/vms/_lookups.tf` (kept)

```hcl
locals {
  alpine_template_name = "alpine-3.24-cloud-template"
}

data "proxmox_virtual_environment_vms" "alpine_template" {
  node_name = "pve-node-01"

  filter {
    name   = "template"
    values = [true]
  }

  filter {
    name   = "name"
    values = [local.alpine_template_name]
  }

  lifecycle {
    postcondition {
      condition     = length(self.vms) == 1
      error_message = "Expected exactly one template named ${local.alpine_template_name}, found ${length(self.vms)}."
    }
  }
}

locals {
  alpine_template_id = one(data.proxmox_virtual_environment_vms.alpine_template.vms[*].vm_id)
}

output "alpine_template_id" {
  description = "VMID of the VM template, looked up by name"
  value       = local.alpine_template_id
}
```

Plan: `Changes to Outputs: + alpine_template_id = 20001`, no `Plan:` line.

### Test VM (temporary)

`environments/dev/vms/Lookup-Test-VM.tf`, based on the working Alpine settings from Task 10:

```hcl
module "lookup-test" {
  source = "../../../modules/vm"

  vm_name     = "Lookup-Test"
  vm_id       = 8811
  template_id = local.alpine_template_id

  cpu_cores    = 1
  memory_mb    = 512
  disk_size_gb = 2
  on_boot      = false

  cloud_init_enabled      = true
  cloud_init_upgrade      = false
  cloud_init_user         = "alpine"
  cloud_init_ssh_keys     = ["ssh-ed25519 AAAA... ops@example.internal"]
  cloud_init_ipv4_address = "10.20.30.125/24"
  cloud_init_ipv4_gateway = "10.20.30.1"

  tags        = ["dev", "test"]
  description = "Task 16 lookup test (template found by name)"
}
```

| Check | Result |
|---|---|
| Plan | `1 to add`, clone `vm_id = 20001`, VM `vm_id = 8811` |
| Apply | `Creation complete after 1m16s [id=9911]` |
| `qm config 8811` | `ipconfig0: gw=10.20.30.1,ip=10.20.30.125/24`, `tags: dev;test` |
| `ssh alpine@10.20.30.125` | `Lookup-Test`, Alpine `3.24.2` |
| Removal | File deleted, `1 destroyed`, `ssh-keygen -R 10.20.30.125` |

Commits on main:
- `feat(dev-vms): look up VM template by name; temporary test VM cloned via lookup`
- `chore(dev-vms): remove Task 16 lookup test VM`

### Templates created

| File | Use |
|---|---|
| `templates/vm-template-lookup.tf` | Copy once per VM stack as `_lookups.tf` |
| `templates/vm-cloud-init-clone.tf` | One VM cloned from the looked-up template with cloud-init, including the VM module's limits (no validation, no automatic gateway) |

---

## Mistakes and Lessons

| What | Lesson |
|---|---|
| Ran `qm config <TEMPLATE-VMID>` literally | Replace placeholders. In bash, `<` is redirection. |
| Error message named the wrong template | Anything used twice goes in a local |
| I first said a null template ID would build an empty VM | Depends on the module. This one picks clone mode with a separate switch, so a null would most likely fail with a provider error. The postcondition gives a clearer message either way. |
| "Why not look up the LXC template too?" | A lookup that can change forces rebuilds of things that must stay put. Pin pets. |
