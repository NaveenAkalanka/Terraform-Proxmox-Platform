# pve-01: Proxmox Home Lab as Code

Terraform code for the Proxmox host **pve-node-01**: every managed VM, LXC container, pool, firewall rule, cloud image, snippet and backup job is defined here. Changes reach Proxmox only through the GitLab pipeline.

This README is the **map**. It doesn't repeat the docs: it tells you which one to open.

> **Sanitized showcase copy. Not connected to real infrastructure.** Names, addresses, IDs and credentials are fictional; security-sensitive operational docs (credentials, access, backups and recovery) are left out. The code is complete and formatted, but `terraform init` stops at the module download: the registry addresses point at a fictional GitLab namespace.

### What this repo shows

- **Environments as folders:** dev, staging, prod and mgmt, each split into `lxc` and `vms` stacks with their own state, plus a firewall stack
- **Reusable, versioned modules** from a private GitLab registry, pinned exactly and promoted dev → staging → prod
- **Every VM build mode** of the VM module: template clone, clone + cloud-init, direct cloud image, vendor-data snippet, custom user-data snippet
- **Containers** as pets (one file each) and cattle (`for_each` over a map), with input validation and an optional guest firewall
- **Platform as code:** pools, cloud images, LXC template, cloud-init snippets, backup jobs, datacenter firewall, IP sets and security groups
- **GitLab CI/CD:** lint gates (`fmt`, `tflint`, `gitleaks`), plans with a summary job, manual applies per environment, MR-only promotion, nightly plan-only drift checks
- **Least privilege:** one pool-limited Proxmox token per environment, a read-only PC
- **Docs:** 27 build-step write-ups, runbooks, templates and a decision log

### Repository layout

```
pve-01/
├── .gitlab-ci.yml             pipeline: lint → plan → summary → apply, drift schedules
├── .tflint.hcl, .gitattributes, .gitignore
├── .env.example               variable names for local plans (dummy values)
├── load-env.ps1               loads .env into a PowerShell session
├── environments/
│   ├── dev/      lxc/  vms/    applied from main
│   ├── staging/  lxc/  vms/    applied from staging, after an MR
│   ├── prod/     lxc/  vms/    applied from prod, after an MR
│   └── mgmt/     lxc/  vms/  firewall/   platform: pools, images, snippets, backups, firewall
├── scripts/                   read-only helpers (PC and host)
└── Documentation/             task docs, runbooks, templates, platform history
```

| | |
|---|---|
| Proxmox | `pve-node-01`, API `https://10.20.30.10:8006` |
| GitLab | `example-org/pve-01` (project 40518273) |
| Runner | `gitlab-runner-01`, shell executor, `concurrent = 5` |
| State | GitLab HTTP backend, one state per stack (address in each stack's `_backend.tf`) |
| Modules | `gitlab.com/example-org/lxc/proxmox`, `gitlab.com/example-org/vm/proxmox` (own repos, exact pins) |
| Provider | `bpg/proxmox` (version in each `.terraform.lock.hcl`) |

---

## 1. Environments and stacks

| Stack | What's in it | Applied from | Token scope |
|---|---|---|---|
| `environments/dev/lxc` | Dev-App-01 (118), Dev-Web-01 (119, guest firewall), Dev-Docker-01 (120, DHCP, nesting), Dev-Worker-01/02 (121-122, `for_each` map), Import-LXC (imported, then removed from state) | `main` pipeline | `dev` |
| `environments/dev/vms` | Import-VM (20010, imported), template lookup by name, Dev-Clone-01 (130, clone), Dev-Alpine-CI-01 (131, clone + cloud-init), Dev-Debian-01 (132, direct image), Dev-Ubuntu-Agent-01 (133, direct image + vendor-data snippet) | `main` pipeline | `dev` |
| `environments/staging/lxc` | staging-web-01 (319), Stage-Api-01 (320, guest firewall), Stage-Queue-01 (321, DHCP) | `staging` pipeline, after an MR | `staging` |
| `environments/staging/vms` | template lookup, Stage-Alpine-01 (330, clone + cloud-init), Stage-Rocky-01 (331, direct image, CPU type host), Stage-Debian-Agent-01 (332, direct image + vendor-data snippet) | `staging` pipeline | `staging` |
| `environments/prod/lxc` | Prod-App-01 (3009), Prod-Db-01 (3011, protected, guest firewall), Prod-Cache-01 (3012) | `prod` pipeline, after an MR | `prod` |
| `environments/prod/vms` | template lookup, Prod-Ubuntu-Agent-01 (3020, direct image + vendor-data snippet), Prod-Rocky-01 (3021, direct image), Prod-Clone-01 (3022, clone) | `prod` pipeline | `prod` |
| `environments/mgmt/lxc` | Mgmt-Ansible-01 (3008), Mgmt-Jump-01 (3010, protected), Mgmt-Monitor-01 (3013, nesting, guest firewall), Mgmt-Backup-Agent-01 (3014, DHCP) | `main` pipeline | `mgmt` |
| `environments/mgmt/vms` | pools, cloud images, LXC template, snippets (vendor data + user data), backup jobs, Alpine VM template (20001) membership, Mgmt-Tools-01 (3030, direct image + custom user-data snippet), Mgmt-Build-01 (3031, direct image + vendor-data snippet) | `main` pipeline | `mgmt` |
| `environments/mgmt/firewall` | datacenter firewall, IP sets, security groups | `main` pipeline | `mgmt` |

Each stack has its own state. Machines marked "Dummy" in their description were added for this showcase to cover every build mode. The environment tag on a machine (`dev`, `stage`, `prod`, `mgmt`) picks its pool, and each environment's token can only change machines in its own pool.

### How a change travels

```
PC: edit, commit, push to main
        │
        ▼
main pipeline ── lint ── plan dev + mgmt ── summary ── ▶ manual apply dev / mgmt
        │
        ▼
MR main → staging ── plan staging + summary in the MR ── read it ── Merge ── ▶ apply staging
        │
        ▼
MR staging → prod ── plan prod + summary in the MR ──── read it ── Merge ── ▶ apply prod

Every night: plan-only drift check of main (04:30), staging (04:45), prod (05:00), each with a summary
```

---

## 2. House rules

| # | Rule | Why |
|---|---|---|
| 1 | Push to **`main` only**. `staging` and `prod` change through MRs. | One path, always planned and reviewed |
| 2 | **Read the plan** before every merge and apply. Start with job `plan-summary` (one table, incl. REPLACE and FORGET), then the logs of stacks with changes. | The MR report can't see a forget or a replacement |
| 3 | **Apply through the pipeline.** The PC is read-only. | Logs, right branch, right token |
| 4 | Every module is **pinned exactly**. Upgrades go dev → staging → mgmt/prod, one line each. | A module change can't surprise an environment |
| 5 | Secrets never in Git, chat or screenshots. `.env` is gitignored. | State holds secrets in plain text too: treat state copies as secret |
| 6 | New machines start from `Documentation/Templates`. | The templates carry the current module versions and required inputs |
| 7 | Fix drift in code, not from the drift pipeline. | Scheduled pipelines are reports |

---

## 3. "I want to..." (start here)

| I want to... | Open |
|---|---|
| Add an LXC container or VM | a template in `Documentation/Templates` (section 6), then [runbook-promotion](Documentation/Runbooks/runbook-promotion.md) |
| Add a new stack (folder + CI jobs) | [runbook-new-stack](Documentation/Runbooks/runbook-new-stack.md) |
| Promote a change to staging / prod | [runbook-promotion](Documentation/Runbooks/runbook-promotion.md) |
| Change a module and roll it out | [runbook-module-release](Documentation/Runbooks/runbook-module-release.md) |
| Upgrade Terraform, the provider, tflint, gitleaks | [runbook-version-management](Documentation/Runbooks/runbook-version-management.md) |
| Understand a red drift check | [runbook-drift](Documentation/Runbooks/runbook-drift.md) |
| Fix a failed `fmt`, `tflint` or `gitleaks` job | [runbook-ci-quality-gates](Documentation/Runbooks/runbook-ci-quality-gates.md) |
| Bring a hand-built machine under Terraform | [runbook-importing-existing-vms-and-lxcs](Documentation/Runbooks/runbook-importing-existing-vms-and-lxcs.md) |
| Turn on the firewall for a container | [runbook-guest-firewall](Documentation/Runbooks/runbook-guest-firewall.md) |
| Resize an LXC disk | [runbook-lxc-disk-resize-filesystem](Documentation/Runbooks/runbook-lxc-disk-resize-filesystem.md) |
| Build a VM with cloud-init | [runbook-proxmox-terraform-cloud-init-vms](Documentation/Runbooks/runbook-proxmox-terraform-cloud-init-vms.md) |
| Set up a new PC | [runbook-terraform-windows-setup](Documentation/Runbooks/runbook-terraform-windows-setup.md) |
| Know what's behind (modules, provider, Terraform) | `.\scripts\Check-Versions.ps1` |
| Check my change before pushing | `.\scripts\Check-Repo.ps1` |
| See whether Proxmox matches the code | `.\scripts\Plan-All.ps1` (LXC and firewall stacks; `vms` stacks: the pipeline) |
| Do the monthly round on the host | `/root/monthly-check.sh` |
| Know **why** something is built the way it is | [platform-history](Documentation/platform-history.md) (decisions), then the task doc (section 5) |

---

## 4. Runbooks

How to do things. Written from what actually happened, with expected output and troubleshooting.

| Runbook | Use it when |
|---|---|
| [runbook-promotion](Documentation/Runbooks/runbook-promotion.md) | Moving a change main → staging → prod through MRs |
| [runbook-new-stack](Documentation/Runbooks/runbook-new-stack.md) | Adding a stack folder and its 2 CI jobs |
| [runbook-module-release](Documentation/Runbooks/runbook-module-release.md) | Changing, testing, releasing a module; moving each environment to it; a new module repo |
| [runbook-version-management](Documentation/Runbooks/runbook-version-management.md) | Version inventory; upgrading Terraform, provider, tools |
| [runbook-drift](Documentation/Runbooks/runbook-drift.md) | The nightly check is red |
| [runbook-ci-quality-gates](Documentation/Runbooks/runbook-ci-quality-gates.md) | A lint job failed |
| [runbook-importing-existing-vms-and-lxcs](Documentation/Runbooks/runbook-importing-existing-vms-and-lxcs.md) | Importing a machine that already exists |
| [runbook-guest-firewall](Documentation/Runbooks/runbook-guest-firewall.md) | Firewall rollout per container |
| [runbook-lxc-disk-resize-filesystem](Documentation/Runbooks/runbook-lxc-disk-resize-filesystem.md) | Growing a container disk |
| [runbook-proxmox-terraform-cloud-init-vms](Documentation/Runbooks/runbook-proxmox-terraform-cloud-init-vms.md) | Cloud-init and direct-image VMs |
| [runbook-terraform-windows-setup](Documentation/Runbooks/runbook-terraform-windows-setup.md) | Terraform, `.env` and `load-env.ps1` on a Windows PC |

---

## 5. History and task docs (why things are the way they are)

[platform-history](Documentation/platform-history.md): how the platform was built (milestones), the change log, and the decisions with their reasons. Add a change-log row for every significant change.

One doc per build step: concepts, decisions, what went wrong.

| # | Doc | Topic |
|---|---|---|
| 01 | [task-01](Documentation/task-01-proxmox-setup.md) | Proxmox service account, role, first API token |
| 02 | [task-02](Documentation/task-02-repository-structure.md) | Repository structure |
| 03 | [task-03](Documentation/task-03-provider-configuration.md) | Provider configuration (bpg/proxmox) |
| 04 | [task-04](Documentation/task-04-vm-module.md) | VM module |
| 05 | [task-05](Documentation/task-05-vm-template.md) | Manual VM template |
| 06 | [task-06](Documentation/task-06-first-vm.md) | First VM through the module |
| 07 | [task-07](Documentation/task-07-gitlab-cicd-pipeline.md) | Pipeline, runner, HTTP state backend |
| 08 | [task-08](Documentation/task-08-lxc-module.md) | LXC module |
| 09 | [task-09](Documentation/task-09-staging-and-production.md) | Staging, prod, mgmt; protected branches |
| 10 | [task-10](Documentation/task-10-cloud-init-vms.md) | Cloud-init and direct QCOW2 deployment |
| 11 | [task-11](Documentation/task-11-importing-resources.md) | Importing; `.env`; running Terraform from the PC |
| 12 | [task-12](Documentation/task-12-lifecycle-rules.md) | Lifecycle rules, Proxmox protection |
| 13 | [task-13](Documentation/task-13-state-operations.md) | `moved`, `removed`, state versions |
| 14 | [task-14](Documentation/task-14-variables-validation-locals-outputs.md) | Validation, locals, outputs |
| 15 | [task-15](Documentation/task-15-for-each-count-dynamic.md) | `for_each` vs `count`, pets and cattle |
| 16 | [task-16](Documentation/task-16-data-sources-functions.md) | Data sources (template lookup by name) |
| 17 | [task-17](Documentation/task-17-terraform-managed-cloud-images.md) | Cloud images managed by Terraform |
| 18 | [task-18](Documentation/task-18-cloud-init-snippets.md) | Snippets over SSH (`snippet-upload`), guest agent |
| 19 | [task-19](Documentation/task-19-pools-and-firewall.md) | Pools per environment, firewall as code |
| 20 | [task-20](Documentation/task-20-module-versioning.md) | Module repos, registry, exact pins |
| 21 | [task-21](Documentation/task-21-module-testing.md) | `terraform test` with a mock provider |
| 22 | [task-22](Documentation/task-22-ci-quality-gates.md) | `fmt`, `tflint`, `gitleaks` |
| 23 | [task-23](Documentation/task-23-merge-request-workflow.md) | Promotion through MRs |
| 24 | [task-24](Documentation/task-24-drift-detection.md) | Nightly drift detection |
| 25 | [task-25](Documentation/task-25-dry-pipeline.md) | CI templates, `_backend.tf` guard, concurrency |
| 26 | [task-26](Documentation/task-26-disaster-recovery.md) | Backups as code, rebuild drill, state recovery |
| 27 | [task-27](Documentation/task-27-per-environment-credentials.md) | A Proxmox token per environment, PC read-only |

---

## 6. Templates

All in `Documentation/Templates/`. Copy into a stack as a `.tf` file, change the marked lines, `terraform fmt -recursive`.

| Template | Builds |
|---|---|
| `Templates/lxc/lxc-pet.template` | One named container (its own file) |
| `Templates/lxc/lxc-cattle-group.template` | A group of identical containers from one map |
| `Templates/lxc/ubuntu-lxc.template` | Plain Ubuntu container |
| `Templates/vm/template-clone-vm.template` | VM cloned from a template (`template_id`) |
| `Templates/vm/alpine-template-clone-vm.template` | VM cloned from the Alpine template |
| `Templates/vm/vm-template-lookup.template` | The lookup that finds a template by name (`_lookups.tf`) |
| `Templates/vm/vm-cloud-init-clone.template` | Clone + cloud-init |
| `Templates/vm/alpine-direct-vm.template`, `debian-direct-vm.template`, `rocky9-direct-vm.template` | VM straight from a cloud image (`local:import/...`) |
| `Templates/vm/vm-guest-agent.template` | Direct image + guest-agent snippet |
| `Templates/security-groups.template`, `ipsets.template` | Firewall groups and IP sets (`mgmt/firewall`) |
| `Templates/module-repo.gitlab-ci.template` | CI for a new module repo |

Working examples of every build mode are in the stacks themselves (section 1).

Every machine needs **exactly one environment tag** in `tags` (`dev`, `stage`, `prod`, `mgmt`): it picks the pool.

---

## 7. Files at the root

| File | What it is |
|---|---|
| `.gitlab-ci.yml` | The pipeline: stages lint → plan → summary → apply; templates first (`.terraform`, `.plan`, `.apply`, `.rules-*`), the `plan-summary` job, then 2 jobs per stack |
| `.tflint.hcl` | tflint rules (lint stage) |
| `.gitattributes`, `.gitignore` | LF line endings; `.env`, state and `.terraform` stay out of Git |
| `load-env.ps1` | Loads `.env` into the current PowerShell session |
| `.env.example` | The variable names `.env` needs, with dummy values. Copy to `.env` and fill in. |
| `.env` | **Local only, gitignored.** Credentials for local plans; see `.env.example` for the variable names |
| `scripts/` | Helper scripts (read-only): see section 10, "Scripts" |

Inside each stack: `_backend.tf` (state address, checked by CI against the folder name), `_provider.tf`, `_versions.tf`, `.terraform.lock.hcl` (commit it), `_outputs.tf` (LXC stacks), `_lookups.tf` (VM stacks that clone), then one file per machine. Some stacks carry a `_terraform.tfvars.example` with dummy values for local runs.

---

## 8. Routines

### After every change

Plan read → applied → next drift run green. Nothing else.

### Monthly round (one evening, 30-60 min)

| ✓ | Check | How |
|---|---|---|
| ☐ | Drift checks were green all month (or every red one was explained) | GitLab → Build → Pipelines, filter by schedule |
| ☐ | **Host check:** pools, storage, memory, backup age, versions. Explain every WARN, fix every FAIL | host: `/root/monthly-check.sh` |
| ☐ | Every stack on the latest module release (or on purpose behind) | PC: `.\scripts\Check-Versions.ps1` |
| ☐ | Proxmox matches the code | PC: `.\scripts\Plan-All.ps1`, plus the drift pipelines for `vms` stacks |

### Every 2-3 months

Terraform CLI, provider, tflint, gitleaks: same versions on PC and runner ([runbook-version-management](Documentation/Runbooks/runbook-version-management.md)).

---

## 9. Related repos

| Repo | What |
|---|---|
| `example-org/terraform-proxmox-lxc` | LXC module: CHANGELOG, released on `vX.Y.Z` tags (its test suite is not part of the showcase copy) |
| `example-org/terraform-proxmox-vm` | VM module: same |

---

## 10. Cheat sheet

### Scripts

All read-only. PC scripts need `.\load-env.ps1` first. A downloaded copy needs `Unblock-File` once; a clone doesn't.

| Script | Where | What it tells you |
|---|---|---|
| `.\scripts\Check-Versions.ps1` | PC | Every module pin (stacks + templates) vs the latest registry release; provider version and `required_version` per stack; local Terraform. `-FailIfBehind` exits 1 |
| `.\scripts\Check-Repo.ps1` | PC, after `git add`, before every commit | The CI lint stage locally (`fmt`, `tflint`, `gitleaks` incl. unpushed commits and staged changes) plus: no secret files tracked, no conflict markers, `_backend.tf` matches the folder, every stack has its 2 CI jobs, environment tags match the folder. `-Fast` skips tflint and the history scan |
| `.\scripts\Plan-All.ps1` | PC | Plans every LXC and firewall stack, one table (add / change / destroy / **forget** / **replace**). `*/vms` stacks show `CI only`: they are planned in the pipeline. `-Env`, `-Stack` filter |
| `/root/monthly-check.sh` | Proxmox host (root) | Environment tag vs pool, storage and thin pool, memory, newest backup per pooled guest, versions. Source: `scripts/host/monthly-check.sh`: after a change, copy it to the host again |

Routine before a push:

```powershell
git add <files>
.\scripts\Check-Repo.ps1
git commit -m "<stack>: <what>"
git push origin main
```


### PC: start a session

```powershell
cd C:\src\pve-01
.\load-env.ps1
Get-ChildItem Env: | Where-Object Name -like 'TF_*' | Select-Object Name      # names only, no values
```

### PC: plan one stack (read-only)

`*/vms` stacks are planned in the pipeline only.

```powershell
cd environments\dev\lxc            # an lxc or firewall stack
terraform init -reconfigure        # backend from _backend.tf
terraform plan
cd ..\..\..
```

| Need | Command |
|---|---|
| Newer module after a pin change | `terraform get -update` |
| Validate without state | `terraform init -backend=false` then `terraform validate` |
| Try an expression | `terraform console` |
| What's in state | `terraform state list`, `terraform state show '<address>'` |

### PC: before you push

```powershell
terraform fmt -recursive                        # from the repo root
git status
git diff --stat
git add <files by name>                          # not "git add ." 
git commit -m "<stack>: <what>"
git push origin main
```

### Module pins

```powershell
Select-String -Path environments\*\*\*.tf -Pattern 'version\s*=\s*"\d' | Select-Object Path, LineNumber, Line
Get-ChildItem Documentation\Templates -Recurse -File | Select-String 'version\s*=\s*"\d' | Select-Object Path, Line
```

### Promotion (GitLab)

| Step | Where |
|---|---|
| New MR `main → staging`, then `staging → prod` | Code → Merge requests → New |
| Read the plan | job **`plan-summary`** (one table, all stacks), then the plan job's **Full log** |
| Apply after merge | Build → Pipelines → branch pipeline → ▶ `apply-<env>-<stack>` |
| Who deployed what | Operate → Environments |
| State versions | Operate → Terraform states |

```powershell
git fetch origin
git --no-pager log --oneline -3 origin/prod      # what prod has
```

### Module repo: release

```powershell
cd C:\src\terraform-proxmox-lxc      # or -vm
git pull
terraform fmt -recursive
terraform test                      # test suite not included in this showcase copy
tflint --format compact
gitleaks git . --redact --no-banner --log-opts="-5"
git add -A; git commit -m "feat: <what>"; git push
# pipeline green, CHANGELOG updated, then:
git tag -a vX.Y.Z -m "vX.Y.Z: <summary>"
git push origin vX.Y.Z
```

### Proxmox host

| Need | Command |
|---|---|
| Container / VM state | `pct status <id>`, `qm status <id>` |
| Config | `pct config <id>`, `qm config <id>` |
| Pool members | `grep '^pool:' /etc/pve/user.cfg` |
| Container firewall on? | `cat /etc/pve/firewall/<id>.fw` (look for `enable: 1`) |
| Monthly host check | `/root/monthly-check.sh` |
| Disk and memory | `lvs`, `pvesm status`, `free -h` |
| Recent tasks | Datacenter → Tasks (GUI) |

In bash, token IDs go in **single quotes**: inside double quotes `!` triggers history expansion.

### Runner

```bash
gitlab-runner status
gitlab-runner verify
terraform version; tflint --version; gitleaks version; jq --version
```

### When something fails

| Symptom | First look |
|---|---|
| `Permission check failed (/..., <privilege>)` | the error names the path and the missing right; each token is limited to its own pool ([task-27](Documentation/task-27-per-environment-credentials.md)) |
| `Error acquiring the state lock` | someone else is running; stale: `task-13-state-operations.md` |
| Drift check red | job `plan-summary` of that pipeline (which stacks), then [runbook-drift](Documentation/Runbooks/runbook-drift.md) |
| Lint job red | [runbook-ci-quality-gates](Documentation/Runbooks/runbook-ci-quality-gates.md) |
| State auth error on the PC | `.\load-env.ps1`, then check the `TF_HTTP_*` values in `.env` |
| Jobs pending | runner: `gitlab-runner status` |
| A plan wants to **replace** a machine | stop. Read `# forces replacement` lines; don't apply until understood |
