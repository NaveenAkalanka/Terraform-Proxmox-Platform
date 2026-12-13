# Task 15: `for_each`, `count`, and Dynamic Blocks

**Status:** ✅ Done
**Scope:** a local lab (`C:\src\count-lab`) and a temporary test group in `environments/dev/lxc`
**Goal:** Build many similar things from one block, understand why `for_each` is safer than `count`, and decide when a map beats one file per container.

---

## Summary

| Part | What happened | Result |
|---|---|---|
| `count` lab | 3 `terraform_data` boxes, middle one removed | The real web-c was destroyed and web-b's object was renamed to pretend to be web-c |
| `for_each` lab | Same boxes keyed by name, middle one removed | Only web-b destroyed |
| Real test group | `module "test"` with `for_each` over a map: Test-01..03 (VMIDs 8801-8803, IPs .121-.153) | Created through the pipeline |
| Remove one, add one | Test-02 out, Test-04 in | `1 to add, 0 to change, 1 to destroy`. Test-01 and Test-03 untouched. |
| Automatic outputs | `for` expression + `merge()` in dev's `_outputs.tf` | New group members appear in outputs without editing `_outputs.tf` |
| Dynamic blocks | Read the module's existing `device_passthrough` dynamic block | Understood, plus an `ignore_changes` catch |
| Cleanup | Test group removed through code and pipeline | `pct list` shows no 99xx containers |

**Done when:**
- [x] Adding or removing one map entry changes only that instance
- [x] You can explain why `for_each` is safer than `count` for named resources
- [x] You've decided when to use a map and when to use separate files

Related files: `templates/lxc-pet.tf`, `templates/lxc-cattle-group.tf`, `template-lxc-cattle-group.md`.

---

## Important Concepts

### `count` vs `for_each`: the cinema row

Three friends sit in a row: Anna, Ben, Chen.

| | Identity | Ben leaves |
|---|---|---|
| **`count`** | Numbered seats `[0] [1] [2]` | Chen slides into seat 1. Terraform sees seat 1 "changed" and seat 2 "gone". |
| **`for_each`** | Name tags `["Anna"] ["Ben"] ["Chen"]` | Only the "Ben" seat goes. Nobody moves. |

A real container can't slide between seats. With `count`, Terraform **reshapes whatever object is already in each seat**: the container in seat 1 is reconfigured to become someone else, and the one in the last seat is destroyed. For containers, a VMID change forces `-/+` replace, so several real containers get rebuilt empty.

### Why `for_each` is safer for named things

- `count` identifies objects by **position**. Removing one from the middle shifts every position after it.
- `for_each` identifies objects by **name** (map key or set value). Removing one name affects only that name.

### When `count` is still fine

| Use | Example |
|---|---|
| On/off switch | `count = var.enable_backup ? 1 : 0` (one or none, no list to shift) |
| Truly identical, disposable copies | N workers where it doesn't matter which one is #2 |

For containers with names, IPs or data: always `for_each`.

### `for_each` syntax

```hcl
resource "terraform_data" "box" {
  for_each = toset(var.names)   # list -> set: each value once, no positions
  input    = each.key
}
```

| Expression | Meaning |
|---|---|
| `toset(list)` | Turns a list into a set for `for_each` |
| `each.key` | The current key (set value or map key) |
| `each.value` | The current map value (for a set, same as `each.key`) |
| Address | `box["web-a"]` instead of `box[0]` |

### `for_each` on a module

A whole module can be repeated. Each map entry becomes one complete container:

```hcl
module "test" {
  source   = "../../../modules/lxc"
  for_each = local.test_boxes

  hostname     = each.key
  container_id = each.value.id
  ip_address   = each.value.ip
  # ...
}
```

Address of one member: `module.test["Test-02"].proxmox_virtual_environment_container.this`

A module with `for_each` is itself a **map** of module instances, which is what makes automatic outputs possible.

### Automatic outputs with `for` and `merge()`

```hcl
output "containers" {
  value = merge(
    # pets: one entry each, by hand
    {
      (module.dev-app-01.hostname) = {
        id      = module.dev-app-01.container_id
        ip      = module.dev-app-01.ip_address
        gateway = module.dev-app-01.gateway
      }
    },
    # cattle: one entry per map item, automatically
    {
      for key, box in module.test : box.hostname => {
        id      = box.container_id
        ip      = box.ip_address
        gateway = box.gateway
      }
    }
  )
}
```

| Part | Meaning |
|---|---|
| `for key, box in module.test` | Go through every member. `box` is that member's outputs. |
| `box.hostname => { ... }` | Build one map entry per member |
| `merge(a, b)` | Combine the hand-written and automatic parts into one map |

Adding `Test-05` to the group's map needs **no** change to `_outputs.tf`. This removes the Task 14 maintenance cost for anything built as a group.

### Pets vs cattle: map or separate files

> **Would I be upset if it were destroyed and rebuilt empty?**
> Yes: **pet**, its own file (often `protection = true`).
> No: **cattle**, a map with `for_each`.

Both can live in the same stack, using the same module.

| | One file per instance | One map + `for_each` |
|---|---|---|
| Adding a container | Copy a file, edit ~15 lines | Add one line |
| Different settings per container | Easy | Possible, but the map entries grow |
| Reading one container's config | Open its file | Find its line |
| Outputs | One hand-written entry each | Automatic |
| Git history of one container | `git log <file>` | Mixed with the whole group |
| Blast radius of a typo | One container | The whole group |

**Promoting cattle to pet:** moving `module.test["Test-03"]` into its own file changes its address to `module.test-03`. Add a `moved` block (Task 13), or Terraform destroys and recreates it.

### Dynamic blocks

`for_each` repeats **resources or modules**. A dynamic block repeats a **nested block inside one resource** (`network_device {}`, `disk {}`, `device_passthrough {}`).

Analogy: `for_each` is ordering three cars. A dynamic block is one car with "one roof rack per item on my list".

The LXC module already has one (`modules/lxc/main.tf`):

```hcl
dynamic "device_passthrough" {
  for_each = var.device_passthrough   # one block per list item; [] = none
  content {
    path = device_passthrough.value.path
    mode = device_passthrough.value.mode
  }
}
```

| Part | Meaning |
|---|---|
| `dynamic "device_passthrough"` | Which nested block to generate |
| `for_each` | The list. Empty list = zero blocks. |
| `content { }` | Template for each block |
| `device_passthrough.value` | The current item. Inside a dynamic block the loop variable is named after the block, not `each`. Rename with `iterator = dev` to write `dev.value.path`. |

Using it needs **no module change**. An instance just passes a list:

```hcl
  device_passthrough = [
    { path = "/dev/dri/renderD128" },
    { path = "/dev/ttyUSB0" },
  ]
```

**Catch:** the module has `lifecycle { ignore_changes = [device_passthrough] }`. Devices are applied when a container is **created**. Adding devices to an existing container shows `No changes` and does nothing (the same silent behaviour as Import-VM's tags in Task 14). The reason it was added in Task 08 isn't recorded. See the Parking Lot.

### A new module block needs `init`

| Change | `terraform init` needed locally? |
|---|---|
| Editing code inside an existing module | No, module files are read fresh on every plan |
| Adding a new `module` block | **Yes**, it must be registered in `.terraform/modules/modules.json` |

Error without it: `Module not installed`. `init` without `-upgrade` keeps the provider version from the lock file. The pipeline always runs `init`.

---

## Scenario Reference

| Scenario | What happens / correct action |
|---|---|
| Remove a middle entry from a `count` list | Later entries shift. Objects are reconfigured or replaced. Avoid `count` for named things. |
| Remove an entry from a `for_each` map | Only that entry is destroyed |
| Rename a map key | New identity: destroy + create. Use a `moved` block if the container must survive. |
| Add a member to a group | One map line. Plan: `1 to add`. Outputs update automatically. |
| A group member becomes important | Own file + `moved { from = module.test["X"]  to = module.x }` |
| `Module not installed` | Run `terraform init` (new module block) |
| Delete the group file but keep `for ... in module.test` in outputs | Plan fails: `Reference to undeclared module`. Remove both in the same commit. |
| Need two devices in one container | Pass a two-item `device_passthrough` list. No module change. Only works at creation. |
| `HTTP remote state endpoint requires auth` even after `load-env.ps1` | The GitLab token in `.env` expired: create a new one. |

---

## Implementation

### Lab: `count` vs `for_each`

Folder `C:\src\count-lab`, next to `pve-01`, local state, built-in `terraform_data` (no Proxmox, no GitLab). A local apply is fine here: it's a sandbox, not shared state.

**`count` version:** list `["web-a", "web-b", "web-c"]`, then `"web-b"` removed:

```
# terraform_data.box[1] will be updated in-place
  ~ input  = "web-b" -> "web-c"
# terraform_data.box[2] will be destroyed
# (because index [2] is out of range for count)
Plan: 0 to add, 1 to change, 1 to destroy.
```

The IDs showed it: the object that was really web-c (`a246…`) was destroyed, and web-b's object (`0d7d…`) was renamed to web-c.

**`for_each` version:** same list with `for_each = toset(var.names)`:

```
# terraform_data.box["web-b"] will be destroyed
# (because key ["web-b"] is not in for_each map)
Plan: 0 to add, 0 to change, 1 to destroy.
```

### Real test group (dev)

`environments/dev/lxc/Test-Group.tf` (temporary, now deleted):

```hcl
locals {
  test_boxes = {
    "Test-01" = { id = 8801, ip = "10.20.30.121/24" }
    "Test-02" = { id = 8802, ip = "10.20.30.122/24" }
    "Test-03" = { id = 8803, ip = "10.20.30.123/24" }
  }
}

module "test" {
  source   = "../../../modules/lxc"
  for_each = local.test_boxes

  hostname     = each.key
  container_id = each.value.id
  ip_address   = each.value.ip

  cpu_cores    = 1
  memory_mb    = 256
  swap_mb      = 0
  disk_size_gb = 2
  on_boot      = false

  tags        = ["dev", "test"]
  description = "Task 15 test group (for_each)"
  password    = var.lxc_password
  ssh_keys    = []
}
```

`tags = ["dev", "test"]` passes the Task 14 rule: exactly one environment tag, plus an extra label.

| Step | Plan | Proxmox afterwards |
|---|---|---|
| Create | `3 to add` | 8801, 8802, 8803 running |
| Remove Test-02, add Test-04 (8804, .124) | `1 to add, 0 to change, 1 to destroy` | 8801, 8803, 8804 |
| Automatic outputs added | `Changes to Outputs` only | unchanged |
| Remove the group (file + outputs part) | `0 to add, 0 to change, 3 to destroy` | no 99xx containers |

With `count`, the same "remove Test-02, add Test-04" would have been `2 to add, 2 to destroy`: the real Test-03 rebuilt empty as Test-04, a new empty Test-03 where Test-02 was, and both fighting over VMID 8803 in one apply.

### Templates created

| File | Purpose |
|---|---|
| `templates/lxc-pet.tf` | One container per file, matching the current module (no gateway/bridge, rules listed, `protection`, outputs entry) |
| `templates/lxc-cattle-group.tf` | `for_each` group with automatic outputs and day-2 notes |
| `template-lxc-cattle-group.md` | Full walkthrough including an Ansible inventory generated from outputs |

`templates/` isn't a stack folder, so Terraform never deploys anything from it.

---

## Side Events

| Event | Outcome |
|---|---|
| GitLab token on the PC expired (`Token is expired`) | New token in `.env`. Pipeline and runner were unaffected (they use per-job tokens). Lesson: put token expiry dates in a calendar. |

---

## Mistakes and Lessons

| What | Lesson |
|---|---|
| Predicted `count` would destroy web-b and change web-c | It's the reverse. Terraform tracks seats, not people. Look at the object IDs in the plan. |
| Thought containers would "move" seats with `count` | Real objects can't move. Each seat's object is reshaped, often by replacing it. |
| Expected adding two devices to need a module change | The dynamic block already exists. Only the instance's list changes. |
| `Module not installed` | A new module block needs `terraform init` locally |
| Lab path assumed the wrong drive | Confirm paths. The workspace is `C:\src`. |
