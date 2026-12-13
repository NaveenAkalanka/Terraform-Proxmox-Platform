# Runbook: Guest Firewall (Proxmox, Terraform)

How to put a container behind the Proxmox firewall, and how to add groups and allowed machines.

**Background:** `task-19-pools-and-firewall.md`
**Templates:** `Documentation/Templates/security-groups.template`, `Documentation/Templates/ipsets.template`, `Documentation/Templates/lxc/lxc-pet.template`, `Documentation/Templates/lxc/lxc-cattle-group.template`

---

## How it fits together

| Piece | Where | Owner |
|---|---|---|
| Datacenter switch (`enable`, policies, `ebtables`) | `/etc/pve/firewall/cluster.fw` `[OPTIONS]` | `environments/mgmt/firewall/datacenter.tf` |
| IP sets (`admins`, ...) | `cluster.fw` `[IPSET ...]` | `environments/mgmt/firewall/ipsets.tf` |
| Security groups (`base`, ...) | `cluster.fw` `[group ...]` | `environments/mgmt/firewall/security-groups.tf` |
| A container's own switch + which groups it joins | `/etc/pve/firewall/<vmid>.fw` | LXC module: `firewall_enabled`, `security_groups` in the container's file |
| NIC flag (`firewall=1`) | `/etc/pve/lxc/<vmid>.conf` `net0` | LXC module: `firewall` (default `true`) |

A container is filtered only when **all three switches** are on: datacenter, its own option, its NIC flag. Its own option is the one that matters: the other two are already on for almost everything.

Once on, a container's incoming policy is **DROP**: anything no group allows is silently dropped. Outgoing is ACCEPT.

**`base` group (every firewalled container):**

| Rule | Source |
|---|---|
| SSH (tcp 22) | `+admins` (a few named management machines) |
| Ping | `10.20.30.0/24` |

Not in `admins` on purpose: the GitLab runner.

---

## A. Put a container behind the firewall

### 1. Check what it listens on

On Proxmox:

```bash
pct exec <id> -- sh -c 'ss -tulnH 2>/dev/null || netstat -tuln 2>/dev/null' | awk '{print $1, $5}' | sort -u
```

Ignore `127.x` and `[::1]` (the container talking to itself). Everything else is a door someone may be using. Ask for each one: who uses it, from where?

Docker inside the container: `docker ps` shows the published ports too.

### 2. Pick or create groups

- SSH only: `base` is enough
- More ports: copy a group from `security-groups.template` into `environments/mgmt/firewall/security-groups.tf`, or write a new one
- A new allowed machine: add it to an IP set (`ipsets.template`)

Admin web pages: source `+admins`. Services every LAN client uses: source the LAN.

### 3. Apply `mgmt-firewall` first (only if groups or IP sets changed)

```powershell
cd C:\src\pve-01\environments\mgmt\firewall
..\..\..\load-env.ps1
terraform fmt -check
terraform plan
```

Commit, push, apply `apply-mgmt-firewall`. Check on Proxmox: `cat /etc/pve/firewall/cluster.fw`.

The container stack **can't** see this stack, so Terraform won't order them for you. A group that doesn't exist yet makes the container apply fail.

### 4. Opt the container in

In its `.tf` file, below `firewall = true`:

```hcl
  firewall_enabled = true
  security_groups  = ["base", "<other groups>"]
```

Local plan, expect **`2 to add`** (or `1 to change` if it was already firewalled and only groups changed):
- `...firewall_rules.this[0]`, one `security_group` per group
- `...firewall_options.this[0]`, `input_policy = "DROP"`, `radv = false`, `macfilter = true`
- **nothing** on the container itself (`~` or `-/+` on `...container.this` = stop)

Staging and prod: edit on `main`, then promote (Task 14 flow). The pipeline of the branch applies it.

### 5. Test from an admin and a non-admin

From an admin machine (make sure the traffic takes the direct path you think it does: `tracert -d` must show one hop):

```powershell
Test-NetConnection <ip> -Port 22 | Select-Object RemotePort, TcpTestSucceeded
```

From a machine that is not an admin (for example the runner):

```bash
timeout 5 bash -c "</dev/tcp/<ip>/22" 2>/dev/null && echo "SSH: OPEN" || echo "SSH: BLOCKED"
ping -c2 -W2 <ip> | tail -2
```

Expected: admin `True`; non-admin `BLOCKED`, ping ok. Test every extra port the same way, from a machine that should get in and one that shouldn't.

Also check your monitoring: no check for this container turned red.

Open connections survive turning the firewall on (connection tracking). Only new connections are checked.

---

## B. Change things later

| Want to | Do | Plan shows |
|---|---|---|
| Allow a new admin machine | `cidr` block in `ipsets.tf` "admins" | `~ ipset.admins` |
| Open a port for one container | new group, add it to that container's `security_groups` | mgmt-firewall: `+ group`; container stack: `~ firewall_rules` |
| Open a port for all `base` members | new `rule` block in `base` | `~ group.base`. Affects every member: `grep -l 'GROUP base' /etc/pve/firewall/*.fw` |
| Take a container out | `firewall_enabled = false` (or delete the two lines) | `2 to destroy`: options first, then rules, so it's never "on with no rules" |
| Rename / delete a group | first remove it from every container, apply those, then delete the group | a container still pointing to it fails |

---

## C. Containers not built by the module

The LXC module can only firewall containers it manages. Two routes for the others:
1. **Import them first** (Task 11, `runbook-importing-existing-vms-and-lxcs.md`), then opt in like any module container. Cleaner, more work.
2. **Firewall-only:** declare `proxmox_virtual_environment_firewall_rules` and `..._firewall_options` for that `container_id` directly in `mgmt/firewall` (copy the two resources from the `terraform-proxmox-lxc` module, with `depends_on` from options to rules). Terraform then owns the firewall, not the container.

**Monitoring checks are incoming traffic** for the machines they check. Ping passes `base`; TCP or HTTP checks don't. Give monitored containers a group that allows the monitoring host (templates), or they show as down while they're fine.

**Check before any host-level change:** `pve-firewall localnet` must show the real LAN (Task 19).

---

## D. Quick checks

```bash
pve-firewall status                       # enabled/running
cat /etc/pve/firewall/cluster.fw          # options, IP sets, groups
cat /etc/pve/firewall/<id>.fw             # one container's options + GROUP lines
grep -l 'GROUP base' /etc/pve/firewall/*.fw   # who's in a group
grep -H 'firewall=1' /etc/pve/lxc/*.conf  # NIC flags
pve-firewall localnet | tail -1           # what the host treats as local
```

The firewall survives reboots: the config is files in `/etc/pve/firewall/`, reloaded at boot.
