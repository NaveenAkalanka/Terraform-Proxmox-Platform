# Task 27: Per-Environment Credentials and GitLab Environments

**Status:** ✅ Done
**Scope:** Proxmox API tokens, `pve-01` `.gitlab-ci.yml`, GitLab CI/CD variables and Environments, both module repos (`terraform-proxmox-lxc` 1.2.1, `terraform-proxmox-vm` 1.2.0), every LXC stack, `Documentation/Templates`
**Goal:** each environment gets its own Proxmox API token, limited to its own pool, so a dev job can't change prod. GitLab records every deployment per environment.

> Sanitized showcase copy: the exact roles, privileges and ACLs are intentionally left out.

---

## Summary

| Part | Result |
|---|---|
| Before | One pipeline token with broad rights, shared by the pipeline and the PC |
| After | One token per environment (`dev`, `staging`, `prod`, `mgmt`), each limited to its own pool; `mgmt` manages the shared platform. The PC gets a separate read-only token. |
| GitLab | One `PROXMOX_API_TOKEN` variable per environment scope (Protected, Masked, Hidden). Jobs declare `environment: $TF_ENV`. The job log prints which token ID was used, never the secret. |
| Proof | A write by the dev token to a prod machine is refused (HTTP 403); the same write to a dev machine succeeds. |
| Module change | LXC **1.2.1**, VM **1.2.0**: machines are created directly in their pool (`pool_id`); the old separate `proxmox_pool_membership` is forgotten, not destroyed. |
| Build modes proven with an environment token | LXC, VM clone, VM direct image, cloud-init (basic and vendor-data snippet), delete |

**Done when:**
- [x] A dev job can't change a prod machine
- [x] Operate → Environments shows the last deployment per environment (commit, time, who)

---

## Important Concepts

### The office building

| Proxmox | Analogy |
|---|---|
| Pool (`dev`, `stage`, `prod`, `mgmt`) | A floor |
| Machine | A room |
| API token | A keycard |
| Before Task 27 | One master key that opened every door |
| After | One keycard per floor. `mgmt` keeps a building-wide card because it runs the building (pools, firewall, images, backups). |

The master key hid every place where Proxmox checks the **room** instead of the **floor**. With floor cards, those checks started saying no, and each one had to be understood and fixed with the narrowest possible change.

### Token rights: the intersection

With privilege separation on, a token can do **only what both the user and the token are allowed**. The user is the upper limit; each token gets its own, smaller set of rights, scoped to its pool plus the shared resources every environment needs (storage for disks, the network bridge, the VM template it clones).

### Same variable name, different value

GitLab picks a variable by the job's **environment**. Four variables are all called `PROXMOX_API_TOKEN`, each with its own environment scope. A job with `environment: dev` only ever receives the dev value. Environment scopes on **project** variables work on GitLab Free.

Analogy: four lockers with the same label in four rooms. Which one you open depends on the room you're in.

### The pool at birth

Proxmox checks creation rights on the new machine's ID **unless the request names a pool**: then it checks the pool. A new ID isn't in any pool yet, so a pool-limited token had no rights there.

The old modules created the machine first, then added it to the pool with a separate resource. The new ones send `pool_id` in the create request:

```hcl
  pool_id = local.env_pool   # from the environment tag

  lifecycle {
    ignore_changes = [pool_id]   # changing it later can rebuild the machine
  }

removed {
  from = proxmox_pool_membership.this
  lifecycle {
    destroy = false              # forget the old membership, don't remove anyone from the pool
  }
}
```

On existing machines the plan shows only:

```
# module.<name>.proxmox_pool_membership.this will no longer be managed by Terraform, but will not be destroyed
Plan: 0 to add, 0 to change, 0 to destroy.
```

It appears **once per stack**, on the apply that drops the record. Later plans are clean.

Analogy: the gym membership used to be a separate card in your wallet. Now it's printed on your ID. You throw away your copy of the card; the gym still has you on its list.

After creation, Proxmox keeps the membership and Terraform doesn't watch it. Changing a machine's environment tag doesn't move it to another pool: move it by hand, or recreate it.

### The environment tag

Both modules require **exactly one** environment tag (`dev`, `mgmt`, `prod`, `stage`) and pick the pool from it. Other tags are free labels.

| `tags =` | Result |
|---|---|
| `["dev"]`, `["dev", "test"]` | pool dev |
| `["test"]`, `["dev", "prod"]`, missing | plan fails (validation / required input) |
| `["dev"]` in a **prod** stack | create fails with 403: the prod token has no rights on pool dev |

### Reading is not always a read right

A read-only token can plan the LXC and firewall stacks, but not every VM stack: some details the provider reads are only shown to someone allowed to change them. Rather than give the PC write rights, the `vms` stacks are planned in CI only (`scripts/Plan-All.ps1` marks them `CI only`).

---

## Steps

1. **Inventory:** which token is used where, and confirm no secret is in code (`_provider.tf` reads `TF_VAR_proxmox_api_token`).
2. **CI: environment per job.** Every stack job got `TF_ENV` next to `TF_ROOT`:

```yaml
  # .terraform before_script: shows which token a job got, never the secret
  - echo "Environment ${TF_ENV}, Proxmox token ${TF_VAR_proxmox_api_token%%=*}"

.plan:
  environment: { name: $TF_ENV, action: prepare }   # no deployment recorded
.apply:
  environment: { name: $TF_ENV }                     # records a deployment
```

`${VAR%%=*}` cuts everything from the first `=`, so only the token ID is printed.

3. **Tokens and a first drill:** read a prod machine with the dev token (allowed), write to it (refused), write to a dev machine (allowed).
4. **GitLab variables:** one scoped `PROXMOX_API_TOKEN` per environment; the unscoped variable deleted. Operate → Environments lists dev, mgmt, staging, prod.
5. **Permission walls:** each refused call was reproduced, then fixed with the narrowest change. The biggest fix was in code (pool at creation), not in Proxmox.
6. **Module releases, test first:** LXC 1.2.1 and VM 1.2.0, each with a new test asserting the pool at creation. Both now need Terraform **>= 1.9.0** (a `removed` block inside a module).
7. **Throwaway machines in dev** for every build mode, all removed through code (delete works too).
8. **Rollout** dev → staging → prod (through MRs) → mgmt; every stack showed only the forget, `0 / 0 / 0`.
9. **Templates:** all module pins bumped; VM templates got their required `tags` line.

---

## Mistakes and Lessons

| What | Lesson |
|---|---|
| `"user@realm!$t"` in bash lost the `!` | In interactive bash, `!` inside **double** quotes triggers history expansion. Use single quotes; heredocs with `<<'EOF'` and scripts are safe. |
| The module's tag pipeline failed `fmt` (test file) | Module repos: `terraform fmt -recursive`, or `tests/` is skipped. Fixed forward with 1.2.1. |
| A restored test file still pinned the old module | Check the version line after `git checkout <commit> -- <file>` |
| The lifecycle block pasted outside the resource | `ignore_changes` only works inside the resource it belongs to |
| Expected staging's plan in the `main` pipeline | `main` plans dev and mgmt only. Staging/prod plans appear in the **MR** pipeline (`runbook-promotion.md`). |
| MR Terraform report showed `0 / 0 / 0` for a forget | The report counts add/change/delete only. A forget is invisible there: **read the log** when a `removed` block is involved. |
| Predicted extra refusals for snippets and direct images | Wrong. Test instead of predicting. |
| Predicted "1 to change" for adding a snippet | It's a **replace**. Snippets are for new machines; check the plan for `must be replaced`. |
| Tested the read-only token on one stack only | Test every stack type. A plan that is shown less data can look valid while being wrong. |
