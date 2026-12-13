# Platform history and decisions: pve-01

How this platform was built, and the decisions that shape it. The detailed record of each step is the matching `Documentation/task-NN-*.md`.

**How to keep this file**
- A **significant change** (new capability, new stack type, a changed rule, a removed tool) gets a row in **Change log**.
- A **decision** that someone could reasonably question later gets an entry in **Decisions**: what, why, and when to look at it again. Changing a decision means editing its entry (old reason kept as "Previously").
- Small changes don't belong here: the Git history has them.
- Routines live in the README.

---

## 1. How it was built

| # | Milestone | What it added | Doc |
|---|---|---|---|
| 01 | Proxmox access | Service account `automation@pve`, `TerraformRole`, first API token | `task-01-proxmox-setup.md` |
| 02 | Repository | `environments/<env>/<stack>` layout | `task-02-repository-structure.md` |
| 03 | Provider | `bpg/proxmox` configured | `task-03-provider-configuration.md` |
| 04 | VM module | First reusable module | `task-04-vm-module.md` |
| 05 | VM template | Hand-built template for cloning | `task-05-vm-template.md` |
| 06 | First VM | A VM built through the module | `task-06-first-vm.md` |
| 07 | Pipeline | GitLab CI/CD, own runner (LXC 3000), GitLab HTTP state | `task-07-gitlab-cicd-pipeline.md` |
| 08 | LXC module | Containers through a module | `task-08-lxc-module.md` |
| 09 | Environments | dev, staging, prod, mgmt; protected branches | `task-09-staging-and-production.md` |
| 10 | Cloud-init | Cloud-init and direct QCOW2 deployment | `task-10-cloud-init-vms.md` |
| 11 | Import | Hand-built machines under Terraform; PC setup with `.env` | `task-11-importing-resources.md` |
| 12 | Lifecycle | `prevent_destroy`, Proxmox protection for pets | `task-12-lifecycle-rules.md` |
| 13 | State operations | `moved`, `removed`, restoring a state version | `task-13-state-operations.md` |
| 14 | Validation | Input rules, calculated gateway, container outputs | `task-14-variables-validation-locals-outputs.md` |
| 15 | Pets and cattle | `for_each` groups, one file per pet | `task-15-for-each-count-dynamic.md` |
| 16 | Lookups | VM template found by name, not by ID | `task-16-data-sources-functions.md` |
| 17 | Cloud images | Images downloaded and tracked by Terraform (`mgmt/vms`) | `task-17-terraform-managed-cloud-images.md` |
| 18 | Snippets | Guest-agent vendor-data snippet over SSH as `snippet-upload` | `task-18-cloud-init-snippets.md` |
| 19 | Pools and firewall | Pool per environment (picked by tag), firewall as code (`mgmt/firewall`) | `task-19-pools-and-firewall.md` |
| 20 | Module repos | Modules in own repos, GitLab registry, exact pins | `task-20-module-versioning.md` |
| 21 | Module tests | `terraform test` with a mock provider, gating releases | `task-21-module-testing.md` |
| 22 | Quality gates | `fmt`, `tflint`, `gitleaks` (full history) in CI | `task-22-ci-quality-gates.md` |
| 23 | Merge requests | Promotion main → staging → prod through MRs only | `task-23-merge-request-workflow.md` |
| 24 | Drift detection | Nightly plan-only checks per branch | `task-24-drift-detection.md` |
| 25 | DRY pipeline | CI templates, 2 jobs per stack, `_backend.tf` guard, `concurrent = 5` | `task-25-dry-pipeline.md` |
| 26 | Disaster recovery | Backups as code, rebuild drill | `task-26-disaster-recovery.md` |
| 27 | Credentials per environment | Pool-limited token per environment, PC read-only | `task-27-per-environment-credentials.md` |

---

## 2. Change log

Newest first. One line per significant change.

| Date | Change | Where |
|---|---|---|
| 2026-12-13 | This file replaces the learning tracker; the platform is operated from here on | `Documentation/` |
| 2026-12-12 | CI `plan-summary` job: one table per pipeline (also from failed plans), with REPLACE and FORGET | `.gitlab-ci.yml` |
| 2026-12-12 | Scripts: `Check-Versions.ps1`, `Check-Repo.ps1`, `Plan-All.ps1` (PC), `monthly-check.sh` (host) | `scripts/` |
| 2026-12-12 | README as the map of the repo, with routines and a cheat sheet | `README.md` |
| 2026-12-12 | One Proxmox token per environment plus a read-only PC token; the shared pipeline token deleted | Proxmox, GitLab variables |
| 2026-12-12 | LXC module 1.2.1 / VM module 1.2.0: machines created directly in their pool | all LXC stacks, templates |
| 2026-12-11 | Backup jobs per pool; LXC template as code; template 20001 in pool mgmt | `mgmt/vms` |

Earlier changes: the milestone docs in section 1.

---

## 3. Decisions

### Structure

**One folder and one state per environment and stack type.**
Why: a mistake or a lock in one stack can't touch another; each plan is small and fast. Workspaces would share code and hide which environment you're in.
Revisit: if the number of stacks makes the CI file unmanageable (`parallel: matrix:`).

**State in GitLab's HTTP backend.**
Why: no extra service; locking, versions and access control come with the project. GitLab as a single point of failure is covered by a separate state copy.
Revisit: if GitLab becomes unreliable or the state needs encryption at rest.

**Modules in their own repos, published to the GitLab registry, pinned exactly in every stack.**
Why: a module change can't reach an environment until its pin is bumped on purpose; upgrades go dev → staging → mgmt/prod. `~>` ranges were tried and dropped.
Revisit: never, as long as there's more than one environment.

**Pets in their own file, cattle in a map (`for_each`), never `count` for named machines.**
Why: removing one entry changes only that machine; `count` re-indexes and destroyed the wrong container in the lab.

### Change process

**Push to `main` only; staging and prod change only through MRs; every merge is followed by its apply.**
Why: one path, always planned and reviewed; branches and real infrastructure never disagree.
Previously: direct pushes to each branch (until Task 23).
Revisit: feature branches and approvals only with a second person.

**Applies are manual, in the pipeline, never from the PC.**
Why: right branch, right token, a log, the latest commit. The PC token can't write.

**Scheduled pipelines are plan-only drift reports, fixed from branch pipelines or MRs.**
Why: an apply button in a nightly pipeline invites fixing reality from the wrong place.

**Plans are read from `plan-summary` first, then the logs.**
Why: GitLab's MR report counts only add/change/delete; it can't see a forget (`removed` block) or a replacement.

### Security

**A Proxmox token per environment, limited to its pool (`privsep 1`); `mgmt` keeps platform rights.**
Why: a dev job can't change or delete prod; a leaked variable opens one floor, not the building.

**The PC is read-only.**
Why: a leaked `.env` reads but can't change anything. Cost: `vms` stacks can't be planned from the PC (VM disk details and snippet lists need write rights), so they're planned in CI only.

**Snippets uploaded over SSH as `snippet-upload` (no sudo, one writable folder), only by `mgmt/vms`.**
Why: the Proxmox API can't upload snippets; root SSH would hand out the host.

**Secrets never in Git, chat or screenshots; gitleaks scans the full history on every push.**
Why: state and logs already hold enough secrets; Git history is forever.

**Trivy/Checkov not in CI.**
Why: almost no Proxmox rules, so "0 findings" checked nothing relevant.
Revisit: policy as code for this repo's own rules.

### Platform

**Pool per environment, picked by the machine's environment tag; machines created directly in their pool.**
Why: one tag decides environment, pool, backups and token rights. After creation the pool is ignored (changing it could rebuild the machine): moving a machine is a hand step.

**Backups: one job per pool.**
Why: everything Terraform manages is in a pool, so it's backed up automatically.

**Cloud-init extras as vendor data, not user data.**
Why: Proxmox keeps setting user, key, IP and hostname; the snippet only adds. Adding or changing a snippet on an existing VM replaces the VM.

**Images and the LXC template downloaded by Terraform (`mgmt/vms`), pinned by URL and checksum.**
Why: no hand-copied files on the host; a rebuild downloads the same versions. Risk: old URLs disappear over time.

### Tooling

**Helper scripts in `scripts/` are read-only; `Check-Repo.ps1` runs before every commit.**
Why: the scripts remember what one person can't; read-only means they can never be the cause of an incident.

**Runner: shell executor, 2 CPU / 3 GiB, `concurrent = 5`.**
Why: measured peak ≤ 680 MiB with 5 jobs; a push pipeline takes ~1 minute.
Revisit: if host memory gets tight.

**`rules: changes:` (plan only changed stacks) not used.**
Why: an earlier unapplied change would lose its apply button; the gain is seconds.
Revisit: with many more stacks or slow plans.
