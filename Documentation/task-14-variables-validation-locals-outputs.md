# Task 14: Variables, Validation, Locals, Outputs

**Status:** ✅ Done
**Scope:** `modules/lxc`, all LXC stacks (dev, mgmt, staging, prod), plus one fix in `dev/vms`
**Goal:** Make the code safer to type (validation), easier to change (one place for network values), and easier to read back (outputs).

---

## Summary

| Part | What changed | Effect on Proxmox |
|---|---|---|
| Locals | The module calculates the gateway from the IP. Instances no longer set `gateway` or `network_bridge`. | None (plans: `No changes` in all 6 stacks) |
| Validation | 9 rules on the LXC module inputs | None (rules only check inputs) |
| Import-VM tags | `ignore_changes = [tags]` removed, tag set to `dev` | 1 in-place update (tag `lab` to `dev`) |
| Outputs | Module exposes `ip_address` and `gateway`. Each LXC stack has `_outputs.tf` with a `containers` map. | None (output-only applies) |

**Done when:**
- [x] A bad input fails at plan time with a clear message
- [x] Network values are defined in one place (reworded: see "Locals only work inside one stack")
- [x] Outputs show each container's IP after apply

---

## Important Concepts

### Variables, validation, locals, outputs

| Tool | Analogy (order form) | Job |
|---|---|---|
| Variable | A form field | An input to a module |
| Default | A pre-filled field | Used when the caller doesn't set the input |
| Validation | The form refusing "abc" in the phone field | Rejects a bad input at plan time, with your message |
| Local | Your saved address | A value calculated or written once, reused inside one module or stack |
| Output | The receipt | Reports facts after apply |

### Define with one word, read with another

| Defined with | Read with |
|---|---|
| `variable "x" { }` | `var.x` |
| `locals { x = ... }` | `local.x` |
| `output "x" { }` in a module | `module.<name>.x` from the calling stack |

`locals` is the shelf (holds many values), `local.x` takes one jar from it. Several `locals {}` blocks are allowed. Names must be unique across all of them.

### Locals only work inside one stack

Each stack folder (`dev/lxc`, `prod/lxc`, ...) is a separate room with its own run and its own state. A local written in one room can't be read in another. With one container per stack in dev, staging and prod, per-stack locals would add code instead of removing it.

What actually removes repetition here:
- **Module defaults** for values that are the same everywhere (`network_bridge = "vmbr0"` already existed)
- **A local inside the module** for values that can be calculated (the gateway)

### Calculating the gateway

```hcl
locals {
  # DHCP: the router provides the gateway, so don't set one.
  # Static IP: use the gateway the instance gave, otherwise the .1 of its own network.
  gateway = var.ip_address == "dhcp" ? null : coalesce(var.gateway, cidrhost(var.ip_address, 1))
}
```

| Function | Meaning | Example |
|---|---|---|
| `cidrhost(net, n)` | The nth address in a network. Works from any address in the network, not only `.0`. | `cidrhost("10.20.30.39/24", 1)` = `"10.20.30.1"` |
| `coalesce(a, b)` | The first value that isn't null. The instance's own value wins. | `coalesce("10.20.30.250", ...)` = `"10.20.30.250"` |
| `cond ? x : y` | If / else | DHCP gets `null` |

If the network moves to `10.20.50.0/24`, the gateway follows the IP automatically. An unusual network can still set `gateway` explicitly.

### Blast radius of a module change

One edit in `modules/lxc` reaches every stack that uses the module, in every environment, once the code reaches that branch. That's the point of "one place", and also the risk. Every module change gets a plan in every stack before it's committed.

### Validation

```hcl
variable "ip_address" {
  type    = string
  default = "dhcp"

  validation {
    condition     = var.ip_address == "dhcp" || can(cidrhost(var.ip_address, 0))
    error_message = "ip_address must be \"dhcp\" or an IPv4 address with a prefix, like \"10.20.30.60/24\". Got: \"${var.ip_address}\"."
  }
}
```

- `condition` must be **true** for a good value.
- `error_message` is shown to the person who made the mistake. Include the bad value with `${var.x}`.
- Validation runs **at the door**, before any module code uses the value and before Terraform talks to Proxmox. A bad IP produces only the friendly message, never a `cidrhost` crash deeper in the module.

| Helper | Meaning |
|---|---|
| `can(expr)` | `true` if the expression works, `false` if it would crash |
| `try(expr, fallback)` | The expression's value, or the fallback if it crashes |
| `regex(pattern, text)` | Checks a text pattern. Wrap in `can()`. |
| `a \|\| b` / `a && b` | Or / and |

### Rules and defaults must agree

| Mistake | Effect | Fix |
|---|---|---|
| `default = null` (auto-assign) + a range check | `null >= 100` crashes, so the default is always rejected | `var.x == null \|\| try(<range check>, false)` |
| A default that fails its own rule | The variable looks optional but is effectively required | Remove the default |
| A default that **passes** a safety rule, e.g. `tags = ["dev"]` | A forgotten value is silently filled in. A prod container would be tagged `dev`. | Remove the default. A safety rule should fail loudly, not guess. |

### Required argument vs validation

With no default and no value, Terraform stops **before** validation: *"The argument "tags" is required"*. Validation can only check a value that was handed over. Both block the plan.

### Outputs live in state

| Piece | Where | What |
|---|---|---|
| `_outputs.tf` | Code (Git) | The receipt template |
| Output values | **State** (GitLab) | The printed receipt, saved by **apply** |
| `terraform output` | PC or runner | Reads the receipt from state |

- A **plan** shows `Changes to Outputs:` but saves nothing. `terraform output` still says "No outputs found" until an apply.
- An output-only apply ends with `0 added, 0 changed, 0 destroyed` and an `Outputs:` section.
- The apply runs on the runner, and your PC reads the same values because both use the same state in GitLab.
- Module outputs are only visible to the calling stack. The stack must re-export them in its own `output` block.
- Once saved, outputs that haven't changed don't appear in a plan. A plan with nothing to do says `No changes` again. Only an **apply** log always ends with an `Outputs:` section.

### What outputs are for (start to end)

Analogy: a contractor (Terraform) builds a house from a blueprint (code) and hands over a sheet of facts (outputs).

| Stage | House | Terraform |
|---|---|---|
| Decide what goes on the sheet | "List the house number, meter number, alarm code" | `output` blocks |
| Preview | "Here's what the sheet will say" | plan: `Changes to Outputs` |
| Build and file the sheet | Sheet goes into the office filing cabinet | apply saves values into state (GitLab) |
| Read it later | Anyone with an office key card reads the cabinet | `terraform output`, from PC or runner |
| Others use it | Electricity company reads the meter number | Ansible, scripts, other stacks |

Outputs are most useful for **facts you didn't write yourself**: numbers the system picked (an auto-assigned `container_id`), generated values (MAC address), calculated values (the gateway). An output that only repeats what you typed, and that nothing reads, is maintenance with no benefit.

Real uses in this lab:
- **Auto-picked IDs:** leave `container_id` out, and the output reports what Proxmox chose.
- **Ansible inventory:** a script reads `terraform output -json containers` and writes the inventory, so new containers appear in Ansible without manual edits.
- **Cross-stack values:** another stack reads this stack's outputs via `terraform_remote_state` (for example the jump host IP for a prod firewall rule).

### Who can read outputs

Anyone who can read the state:

| Way | Notes |
|---|---|
| `terraform output` in the stack folder | Needs the repo, `terraform init`, and a token that can read state (`.env` PAT) |
| Apply job log | Until GitLab deletes old job logs |
| GitLab > Operate > Terraform states > Download | The **whole** state, including secrets. Treat the file like a password. |
| Another stack via `terraform_remote_state` | Terraform reads it directly |

```powershell
terraform output                                   # whole receipt
terraform output -json containers | ConvertFrom-Json   # as an object for scripts
$c = terraform output -json containers | ConvertFrom-Json
$c.'Mgmt-Jump-01'.ip                             # one value
$c.PSObject.Properties.Name                        # all container names
```

In PowerShell, names with hyphens need quotes: `$c.Mgmt-Jump-01` is read as `$c.Mgmt` minus `Jump` minus `01`.

### Never output secrets

The LXC password is already in state in plain text, output or not. Outputting it adds exposure: pipeline logs and `terraform output` on any PC. `sensitive = true` hides the value in plans and logs (`(sensitive value)`), but `terraform output -json` and the state file still reveal it. Don't put secrets on the sheet at all.

### Decision: keep the stack outputs

Options considered: keep as is, move outputs into each instance file, remove the stack outputs and keep only the module outputs, remove everything. **Kept as is**, because the Ansible project is expected to consume them (inventory).

Accepted cost: **when adding or removing a container, update that stack's `_outputs.tf` too.** Forgetting it causes no error, so the container is simply missing from the list.

### `ignore_changes` hides differences in both directions

Import-VM had `ignore_changes = [tags]` (from Task 12). Changing the tag in code produced `No changes`, because Terraform wasn't looking. Removing it made the real difference visible (`~ "lab" -> "dev"`). Use `ignore_changes` only for a setting something else legitimately controls.

### File names

Terraform reads every `.tf` file in a folder as one configuration. The name only helps humans. Exception: `override.tf` and `*_override.tf` are loaded last and overwrite other settings. Convention in this repo: stack plumbing files start with `_` (`_backend.tf`, `_outputs.tf`).

---

## Scenario Reference

| Scenario | What happens / correct action |
|---|---|
| Typo `10.20.30.60` (no `/24`) | Plan fails with the ip_address message, pointing at the instance file and line |
| Hostname with an underscore | Plan fails with the hostname message |
| New container without `tags` | Plan fails: `The argument "tags" is required` |
| `tags = ["prod", "dev"]` | Plan fails: exactly one environment tag required |
| `tags = ["prod"]` on a container in the **dev** folder | **Passes.** The rule checks the count, not that the tag matches the folder (Parking Lot). |
| Leave `container_id` out | Allowed. Proxmox auto-assigns. |
| Network moves to a new subnet | Change the IPs. The gateways follow automatically. |
| Container on a network whose gateway isn't `.1` | Set `gateway` explicitly in that instance. It overrides the calculation. |
| DHCP container | `gateway` = null, `ip` output shows `"dhcp"`, not the real address |
| `terraform output` says "No outputs found" after adding outputs | The apply hasn't run yet. A passing plan job saves nothing. |
| Plan shows `Changes to Outputs` only | Safe to apply through the pipeline. No infrastructure change. |
| New container added | Add its entry to the stack's `_outputs.tf` in the same commit |
| Container missing from `terraform output` | Its entry is missing from `_outputs.tf`, or the apply hasn't run |
| Need a value in a script | `terraform output -json <name> \| ConvertFrom-Json`, quote hyphenated names |
| Big diff after `fmt` | Check with `git diff -w --stat`. Realigned `=` signs show as changes even though only spacing moved. |
| `terraform fmt -check -diff` fails on Windows: `"diff": executable file not found` | Copy the file, run `fmt`, compare with `git --no-pager diff --no-index <copy> <file>` |
| `terraform plan` at the repo root | `No configuration files`. Nothing happens. Plan from a stack folder. |
| `HTTP remote state already locked`, `Who:` is you, a plan, nothing running | Stale lock. Check `Get-Process terraform` and GitLab, then `terraform force-unlock <ID>`. Never `-lock=false`. |

---

## Implementation

### Part 1: Locals

**Inventory** (`Select-String` across `environments`): gateway `"10.20.30.1"` ×5, `vmbr0` ×7, `pve-node-01` ×2, `local-lvm` ×2. Six of the hits were in `import-vm.tf` (generated, left alone). The rest were lines 12-13 of the 5 LXC instances, spread over 4 stacks.

**Decision:** module default and calculation instead of per-stack locals (options compared: module defaults, locals per stack, shared settings module, leave as is).

**Changes:**
- `modules/lxc/main.tf`: `locals { gateway = ... }` added at the top; `gateway = var.gateway` changed to `gateway = local.gateway`. `terraform fmt` also fixed old misaligned `=` and a whitespace-only blank line.
- Removed `gateway` and `network_bridge` from `Dev-App-01.tf`, `Mgmt-Ansible-01.tf`, `Mgmt-Jump-01.tf`, `staging_web_01.tf`, `Prod-App-01.tf`.

**Testing order:**
1. `terraform console` in an empty folder: `cidrhost` and `coalesce` checked with 4 expressions
2. The local added while instances still passed `gateway`: plan `No changes`
3. Lines removed from Dev-App-01 only: plan `No changes`, and `Select-String` confirmed the lines were really gone (not an unsaved tab)
4. Lines removed from the other 4 instances: plans in mgmt, staging and prod all `No changes`

**Commits on main:**
- `45f6649` docs: add task 12 and task 13 reference docs
- `73b1877` style: terraform fmt import-vm.tf
- `c1d3ba8` refactor(lxc): derive gateway from IP in module; drop redundant gateway/bridge from instances

The refactor commit showed `69 insertions, 73 deletions`. `git diff -w` showed the real change was `7 insertions, 11 deletions`. The rest was `fmt` realigning blocks where `network_bridge` had been the longest name.

### Part 2: Validation

Final rules in `modules/lxc/variables.tf`:

| Input | Condition |
|---|---|
| `hostname` | `can(regex("^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$", var.hostname))` |
| `node_name` | same pattern (added by hand) |
| `container_id` | `var.container_id == null \|\| try(var.container_id >= 100 && var.container_id <= 999999999, false)` |
| `ip_address` | `var.ip_address == "dhcp" \|\| can(cidrhost(var.ip_address, 0))` |
| `gateway` | `var.gateway == null \|\| can(cidrhost("${var.gateway}/32", 0))` |
| `cpu_cores` | `var.cpu_cores >= 1` |
| `memory_mb` | `var.memory_mb >= 128` |
| `disk_size_gb` | `var.disk_size_gb >= 1` |
| `tags` | `try(length([for t in var.tags : t if contains(["dev", "mgmt", "prod", "stage"], t)]), 0) == 1`, no default |

Conventions behind the rules: hostnames use letters, digits and hyphens (capitals allowed, no underscores). Every instance carries exactly one environment tag: `dev`, `mgmt`, `prod` or `stage`.

**Testing order:**
1. Conditions tested in `terraform console` first (`can(cidrhost(...))` with 5 values)
2. Inventory of current values: all 5 containers pass every rule
3. Plan in all 4 LXC stacks: `No changes`
4. Smoke test: `/24` removed from Dev-App-01's IP, plan failed with the ip_address message, file restored with `git checkout --`
5. Drill: `tags` removed from Prod-App-01, plan failed with `Missing required argument`, file restored

**Import-VM tag fix** (separate commit): `ignore_changes = [tags]` removed, tag changed to `dev`. Plan `~ "lab" -> "dev"`, `0 / 1 / 0`. Applied through the pipeline. `qm config 20010` shows `tags: dev`.

### Part 3: Outputs

`modules/lxc/outputs.tf` (added):

```hcl
output "ip_address" {
  description = "Configured IPv4 address with prefix, or \"dhcp\""
  value       = var.ip_address
}

output "gateway" {
  description = "Gateway the container uses: calculated from the IP unless set explicitly. null for DHCP."
  value       = local.gateway
}
```

`environments/<env>/lxc/_outputs.tf` (one per LXC stack, one map entry per container):

```hcl
output "containers" {
  description = "Containers in this stack: hostname => id, IP, gateway"
  value = {
    (module.dev-app-01.hostname) = {
      id      = module.dev-app-01.container_id
      ip      = module.dev-app-01.ip_address
      gateway = module.dev-app-01.gateway
    }
  }
}
```

The brackets around the key make Terraform use the **value** of `module.dev-app-01.hostname` as the key.

Result after output-only applies in all 4 stacks:

| Stack | Container | ID | IP |
|---|---|---|---|
| dev | Dev-App-01 | 118 | 10.20.30.134/24 |
| mgmt | Mgmt-Ansible-01 | 3008 | 10.20.30.28/24 |
| mgmt | Mgmt-Jump-01 | 3010 | 10.20.30.29/24 |
| staging | staging-web-01 | 319 | 10.20.30.44/24 |
| prod | Prod-App-01 | 3009 | 10.20.30.39/24 |

All gateways: `10.20.30.1` (calculated).

### Promotion

main (dev, mgmt) → staging → prod. Staging needs a merge commit because it holds its own merge commit (`4ccf7f5`) that main doesn't contain. Prod always **fast-forwards** to exactly what staging tested.

```powershell
git fetch origin

git checkout staging
git merge --ff-only origin/staging
git merge main --no-edit
git --no-pager diff main staging --stat     # must be empty
git push origin staging

git checkout prod
git merge --ff-only origin/prod
git merge --ff-only staging                 # must fast-forward
git --no-pager diff staging prod --stat     # must be empty
git push origin prod

git checkout main
```

---

## Git: the FETCH_HEAD incident

**What happened:** `git checkout staging` followed immediately by `git pull` created a merge commit named *"Merge branches 'main' and 'staging'"*. On prod, the same sequence failed with `fatal: Cannot fast-forward to multiple branches`, because the guard below was already set.

**Evidence:**
- Branch config was clean: each branch's `merge` pointed only to itself.
- No hooks in `.git/hooks`.
- `.git/FETCH_HEAD` on prod contained **two** fetch results: one marking `main` for merge, one marking `prod`.
- A second `git pull` on prod, not straight after a checkout, worked normally.

**Most likely cause:** two fetches writing at almost the same moment, one of them still for the branch just left (main). VS Code's background fetch is the likely second writer (it watches the repo: `vscode-merge-base` entries in `.git/config`). Not proven.

**Guard and habit:**
- `git config pull.ff only` (repo-local, in `.git/config`): a pull can never create a merge commit on its own. Must be set again on any new clone.
- Promotions use `git fetch` + `git merge --ff-only origin/<branch>` instead of `pull` straight after `checkout`.

---

## Mistakes and Lessons

| What | Lesson |
|---|---|
| The repetition was smaller than first assumed (gateway ×5, not "everywhere") | Measure before refactoring. The inventory changed the plan. |
| First plan for locals (gateway as a module default) would have broken DHCP | Read the variable's description and default before changing it |
| `container_id` rule rejected `null` | Every rule must be checked against the variable's default |
| `tags` default `["dev"]` | A default that satisfies a safety rule defeats it |
| Commands run from the wrong folder | Every command block starts with `cd` to an absolute path |
| Old terminal output pasted back into PowerShell | Copy only from code blocks. `PS` is an alias for `Get-Process`, so pasted prompts run it. |
| `Get-ChildItem path\*\lxc\ -Filter x` found nothing | With a wildcard in the path, `-Filter` applies to the folder names. Use `-Recurse` from a plain path. |
| Two `_outputs.tf` files were never saved | A plan with no `Changes to Outputs` means Terraform found no output. Check files exist with `Get-ChildItem -Recurse`. |
| Stale lock on dev-lxc (`Who:` = ops, plan, 2026-10-28 19:29 UTC) | Cause unknown. Check owner, PC processes and GitLab before `force-unlock`. Add `Who:` to plan filters. |
| Expected `terraform output` to work right after the plan | Outputs live in state. Only apply writes state. |
| Outputs felt like a duplicate of the apply log | True for values you typed yourself and nobody reads. Outputs pay off when a tool or another stack consumes them, or for facts you didn't write. |
