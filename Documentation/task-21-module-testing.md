# Task 21: Module Testing

**Status:** ✅ Done
**Scope:** `terraform-proxmox-lxc` and `terraform-proxmox-vm` (tests, CI `test` job, one fix, two new rules), Terraform CLI on the PC and the runner, `pve-01` dev stack and templates
**Goal:** Check every module change automatically before it can be released, without needing the home lab.

---

## Summary

| Part | Result |
|---|---|
| Terraform CLI | PC and runner upgraded `1.15.3` → **`1.17.3`** first (checksum-verified, old binaries kept) |
| LXC module | **25 tests** in 2 files (`validation`, `behaviour`): all 9 input rules, gateway logic, pool from tag, guest firewall on/off and its safety precondition |
| VM module | **12 tests** in 1 file (`modes`): clone mode, direct image mode, cloud-init user vs user-data vs vendor-data, pool, all input rules |
| CI | `test` job in stage `check` of both module repos. `publish` only runs if it passes. |
| Bug found | LXC: `container_id = null` (a documented, valid input) **failed at plan**. Fixed → **`lxc/proxmox 1.1.1`** |
| Gaps found | VM: no rule for clone mode without `template_id` or direct mode without `direct_image_id`. Rules added (test first) → **`vm/proxmox 1.1.0`**, needs Terraform **1.9+** |
| Rollout | Dev on LXC `1.1.1` (`No changes`). All 10 templates on the newest versions. |

**Done when:**
- [x] `terraform test` passes locally (LXC 25, VM 12)
- [x] Tests run in the pipeline (both module repos; releases gated on them)

---

## Important Concepts

### What module tests check (and what they can't)

The tests run in GitLab **without touching the home lab**: no Proxmox, no network, no credentials. They feed the module inputs, run `plan` against a **fake Proxmox**, and check the decisions the module makes:

| Kind | Example |
|---|---|
| **Rules** | a hostname with `_` is rejected |
| **Calculations** | `10.20.30.120/24` → gateway `10.20.30.1` |
| **Choices** | `firewall_enabled = false` → no firewall resources; `prod` tag → pool `prod`; user-data snippet → no Proxmox user |

Analogy: an architect's drawings checked at the office. The door is where it should be, the fire exit exists. Nobody visits the building site.

What they **can't** tell: whether template `20001` exists, whether Proxmox and the API token accept the values, whether the container boots, whether the firewall really blocks the runner. Those are answered by the next layers:

| Layer | Talks to Proxmox? | Catches |
|---|---|---|
| **Module tests** | no | broken rules, wrong calculations, wrong choices, **before a release** |
| `plan` in `pve-01` | reads | wrong IDs, drift, what would really change |
| `apply` in dev first | builds | boot, network, permissions |
| manual checks | yes | "does it actually work as intended" |

Tests that build real resources (`command = apply` against a test environment) exist, but need credentials in CI and are slow. Not used here.

### Anatomy of a test file

```hcl
mock_provider "proxmox" {}          # fake Proxmox: real provider schema, no API calls

variables {                         # a valid baseline for every run in this file
  hostname     = "Test-01"
  container_id = 8899
  tags         = ["dev"]
  ip_address   = "10.20.30.120/24"
}

run "env_tag_picks_the_pool" {      # one check
  command = plan
  variables {                       # override only what this run tests
    tags = ["prod", "web"]
  }
  assert {
    condition     = proxmox_pool_membership.this.pool_id == "prod"
    error_message = "a prod-tagged container must join pool prod"
  }
}

run "underscore_in_hostname_is_rejected" {
  command = plan
  variables {
    hostname = "Bad_Name"
  }
  expect_failures = [var.hostname]  # passes ONLY if this rule fires
}
```

- Files live in `tests/`, end in `.tftest.hcl`, run in **alphabetical order**, each starting fresh
- `assert` reads resources (`proxmox_x.this.attr`), nested blocks (`block[0].attr`), `count` resources (`this[0]`) and outputs (`output.gateway`)
- `expect_failures` takes a variable (`var.x`, for validation rules) or a resource (`proxmox_x.this`, for preconditions)
- `terraform init` first: the mock still needs the provider's schema. No `.env` needed.

### The mock still runs the provider's own checks

With the hostname rule loosened on purpose, the provider complained too: `invalid value for hostname (must be a valid DNS name)`. The mock keeps the real provider's schema and validation. A second safety net, but the module's own rule is still worth having: it fails first, and its message names **the module's** inputs, not the provider's internals.

### Prove a test can fail

A test that can never fail is worthless. Before trusting the first file, the hostname rule was loosened on purpose (`_` allowed): `hostname_with_underscore_is_rejected` failed with `Missing expected failure`, then the rule was put back and `git diff` checked empty.

Analogy: testing a smoke alarm with a lit match, not by looking at its green light.

### One failure hides the rest of the file

When a run fails, the **later runs in the same file** are `skip`ped. With one rule broken, the tags test showed `skip`, not `pass`, so it said nothing about the tags rule. Fix the first failure and run again, and split tests into a few files by topic.

### Test first (test-driven)

For the VM module, the tests for the missing rules were written **before** the rules:
1. write the run with `expect_failures` → it **fails** (proves the gap is real)
2. add the rule → it **passes** (proves the gap is closed)

Analogy: write "must not start without fuel" on the inspection sheet, try it, the car starts anyway. Now you know exactly what to fix and how you'll know it's fixed.

### When tests change

| You changed... | Tests |
|---|---|
| Added an input, rule or output | add a test, same commit |
| Fixed a bug | test that shows the bug first, then the fix |
| Tidied code, same behaviour | don't touch them: they must still pass |
| Changed behaviour on purpose | update the failing test deliberately; CHANGELOG says why |

If the first instinct is "change the test so it passes", ask: did I **mean** to change this? If not, the test caught a mistake.

### Tests gate releases

The `test` job is in stage `check`; `publish` is in the next stage. GitLab starts a stage only when **every** job before it succeeded. A failing test on a tag pipeline means the version never reaches the registry.

Analogy: the printing press only starts once the proofreader signs off.

The `tests/` folder isn't packaged (`tar` packs only the top-level `*.tf`, README, CHANGELOG): callers never download it.

### Why the module repos have no lock file (again)

`terraform init` in a module repo installs the **newest** provider in the module's range (`0.125.1` today), while `pve-01` stays pinned at `0.115.0` by its lock files. So the tests also answer "does the module still work with the latest provider?".

---

## Scenario Reference

| Situation | Result |
|---|---|
| Rule works | `run "..."... pass` |
| `expect_failures` rule doesn't fire | `fail`: `Missing expected failure ... var.X was expected to report an error but did not` |
| A run fails | later runs in that file: `skip` |
| A rule that refers to another variable, Terraform < 1.9 | not allowed: module needs `required_version = ">= 1.9.0"` |
| Null variable inside an `error_message` | `Invalid template interpolation value`, even when the condition passes |
| Missing `template_id` before the VM rule | provider error `clone.0.vm_id is required` (provider's words) |
| Missing `template_id` after | `Clone mode (direct_image_enabled = false) needs template_id ...` (module's words) |
| No `tests/` folder | `terraform test` passes with 0 tests |
| Test job fails on a tag | `publish` doesn't run, version not published: fix, release the next number |

---

## Implementation

### 1. Terraform CLI 1.17.3 (PC and runner)

Upgraded before writing tests, so local and CI behave the same (rule: PC first, then runner; only `plan` on the PC in between).

| | PC | Runner (CT 3000) |
|---|---|---|
| Binary | `C:\terraform\terraform.exe` (only one on PATH) | `/usr/bin/terraform` (`/bin` is the same folder); not from apt although HashiCorp's repo is configured |
| Verify | `Get-FileHash` vs `terraform_1.17.3_SHA256SUMS` → `match: True` | `sha256sum -c` → `OK` |
| Old binary | `C:\terraform\terraform-1.15.3.exe` | `/root/terraform-1.15.3` |
| Check | `terraform version`; dev plan `No changes` | as root and as `gitlab-runner`; pipelines green |

Steps recorded in `runbook-version-management.md`, section 6.

### 2. LXC module tests

`tests/validation.tftest.hcl` (16 runs):

| Accepted | Rejected |
|---|---|
| valid baseline; DHCP + `container_id = null`; extra label next to the env tag (`["prod", "web"]`) | hostname with `_`, starting with `-`, 64 characters; `node_name` with a space; `container_id = 99`; `cpu_cores = 0`; `memory_mb = 64`; `disk_size_gb = 0`; IP without prefix; gateway with prefix; two env tags; no env tag; uppercase security group |

`tests/behaviour.tftest.hcl` (9 runs):

| Run | Checks |
|---|---|
| `gateway_defaults_to_dot_one_of_the_network` | `output.gateway == "10.20.30.1"` |
| `explicit_gateway_wins` | `10.20.30.250` kept |
| `dhcp_sets_no_gateway` | `output.gateway == null` |
| `env_tag_picks_the_pool` | pool `prod`, `output.environment == "prod"` |
| `firewall_is_off_by_default` | no firewall resources; NIC flag on |
| `firewall_on_with_base` | group `base`, `input_policy = "DROP"`, `radv = false`, `macfilter = true`, `dhcp = false` |
| `firewall_lets_dhcp_in_for_dhcp_containers` | `dhcp = true` |
| `firewall_without_groups_is_refused` | precondition fires |
| `firewall_without_nic_flag_is_refused` | precondition fires |

**Bug found:** `dhcp_and_auto_id_are_accepted` failed:

```
Error: Invalid template interpolation value
  on variables.tf line 29, in variable "container_id":
  error_message = "... Got: ${var.container_id}."
  var.container_id is null
```

The condition allowed null, but the message still tried to print it. All five containers set a fixed ID, so it never showed. Fix:

```hcl
    error_message = "container_id must be between 100 and 999999999 (Proxmox limit). Got: ${coalesce(var.container_id, "null")}."
```

Released as **`1.1.1`** (PATCH). Tag pipeline: `fmt`, `validate`, `test` (25 passed), `publish` (`201 Created`). Dev bumped to `1.1.1`: `Downloading ... 1.1.1`, `No changes`.

### 3. VM module tests

`tests/modes.tftest.hcl` (12 runs):

| Run | Checks |
|---|---|
| `clone_mode_clones_the_template` | one `clone` block, `vm_id = 20001`, no `import_from` |
| `direct_image_mode_imports_the_image` | no `clone`, `disk[0].import_from` = the image |
| `cloud_init_is_off_by_default` | no `initialization` block |
| `cloud_init_uses_proxmox_user_and_keys` | `user_account[0].username == "debian"` |
| `user_data_snippet_replaces_proxmox_user` | **no** `user_account` (the snippet creates the user) |
| `vendor_data_keeps_proxmox_user` | `user_account` kept, `vendor_data_file_id` passed through (Task 18) |
| `env_tag_picks_the_pool` | pool `mgmt` |
| `two_environment_tags_are_rejected` | tags rule |
| `bad_user_data_path_is_rejected`, `bad_vendor_data_path_is_rejected` | snippet path rules |
| `clone_mode_without_template_is_rejected` | **new rule** |
| `direct_mode_without_image_is_rejected` | **new rule** |

Written first, the last two failed: clone mode without `template_id` got only the provider's `The argument "clone.0.vm_id" is required`; direct mode was `skip`ped behind it. Rules added in `variables.tf`:

```hcl
variable "template_id" {
  type        = number
  description = "VMID of the Proxmox template to clone from. Required unless direct_image_enabled = true."
  default     = null

  validation {
    condition     = var.direct_image_enabled || var.template_id != null
    error_message = "Clone mode (direct_image_enabled = false) needs template_id: the VMID of the template to clone."
  }
}

variable "direct_image_id" {
  type        = string
  description = "Existing Proxmox import image ID, for example local:import/alpine.qcow2. Required when direct_image_enabled = true."
  default     = null

  validation {
    condition     = !var.direct_image_enabled || var.direct_image_id != null
    error_message = "Direct image mode needs direct_image_id, e.g. \"local:import/debian-13.qcow2\" (see the mgmt/vms \"images\" output)."
  }
}
```

A validation rule that refers to **another** variable needs Terraform **1.9**, so `versions.tf`: `required_version = ">= 1.9.0"`. Variable rules also run **before** the resource is evaluated, so the caller sees the module's message instead of the provider's. The two runs then use `expect_failures = [var.template_id]` / `[var.direct_image_id]`.

Released as **`1.1.0`** (MINOR: new rules and a raised minimum Terraform version).

### 4. CI

Added to both modules' `.gitlab-ci.yml` (and to `Documentation/Templates/module-repo.gitlab-ci.template`):

```yaml
test:
  stage: check
  script:
    - terraform init -backend=false -input=false
    - terraform test
```

### 5. Templates

All 10 module templates in `pve-01` point at the newest versions: LXC `1.1.1` (3), VM `1.1.0` (7). Replaced with VS Code search across `Documentation/Templates` only, matching the whole line including its comment.

### Commits and releases

| Repo | Change |
|---|---|
| `terraform-proxmox-lxc` | `fix: container_id = null no longer fails at plan; add terraform test suite (25 runs) and CI test job` → tag `v1.1.1` (`17ccf43f`) |
| `terraform-proxmox-vm` | `feat: require template_id in clone mode and direct_image_id in direct mode (Terraform >= 1.9); add terraform test suite (12 runs) and CI test job` → tag `v1.1.0` (`4980cbe5`) |
| `pve-01` | `feat(dev-lxc): Dev-App-01 on lxc/proxmox 1.1.1`; `docs: version runbook ...`; `docs: templates pin the newest modules (lxc 1.1.1, vm 1.1.0)` |

---

## Mistakes and Lessons

| What happened | Lesson |
|---|---|
| Predicted the tags test would still pass with the hostname rule broken; it was `skip`ped | A failed run skips the rest of its file. Read `skip` as "unknown", not "fine". |
| `container_id = null` broke plan despite being documented as valid | A rule's `error_message` is part of the rule: a null in it breaks valid inputs. Test the **accepted** cases too, not only the rejected ones. |
| The VM module had only 3 rules | Writing tests exposes what's **not** checked. A missing rule means a late, unclear error for whoever uses the module. |
| Added the VM rules but left the test's `expect_failures` pointing at the resource (written when the plan was a precondition) | Point `expect_failures` at whatever is meant to stop the plan: `var.x` for variable rules, the resource for preconditions. In a step with several edits, check each one is done and saved before running. |
| Restored terminal history looked like fresh output | VS Code's "History restored" replays old output. Check the prompt and timestamps before acting on it. |

---

## Not done (Parking Lot)

- Move staging, mgmt and prod to `lxc/proxmox` `1.1.1` (dev has it)
- VM module still has no rules for name, VM ID, sizes, IP or gateway (the LXC module has them). Add them test-first.
- LXC module could also use cross-variable rules now (e.g. `gateway` only with a static IP); would raise its minimum to Terraform 1.9
- Tests that build real resources (`command = apply`) against a dev test area, with credentials in CI
- Test that an environment tag matches the stack folder (open since Task 14)
