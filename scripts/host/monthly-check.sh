cat > /root/monthly-check.sh <<'EOF'
#!/bin/bash
# Sanitized showcase copy. Not connected to real infrastructure.
# monthly-check.sh - the monthly round on the Proxmox host, in one command.
#
# Read-only. Run as root on pve-node-01:  /root/monthly-check.sh
# Source of truth: pve-01 repo, scripts/host/monthly-check.sh (copy it to the host after changes).
#
# Checks
#   pools         wrong pool = FAIL; tagged but in no pool = WARN (no backup job)
#   storage       local-lvm / local usage, thin pool data and metadata
#   memory        available RAM on the host
#   backups       age of the newest backup of every guest in a pool (backup-nas)
#   versions      pve-manager / pve-container
#
# Exit code: 0 = all OK, 1 = at least one FAIL. WARN doesn't change the exit code.

set -u

NODE="$(hostname)"
BACKUP_STORAGE="backup-nas"
WARN_STORAGE_PCT=80
FAIL_STORAGE_PCT=90
WARN_MEM_AVAIL_PCT=15
WARN_BACKUP_HOURS=36        # daily jobs: older than this means at least one run was missed
FAIL_BACKUP_HOURS=96

FAILS=0
report() {  # report <OK|WARN|FAIL> <check> <detail>
  printf '%-5s %-12s %s\n' "$1" "$2" "$3"
  [ "$1" = "FAIL" ] && FAILS=$((FAILS + 1))
  return 0
}

if [ "$(id -u)" -ne 0 ]; then echo "Run as root."; exit 1; fi
if ! command -v python3 >/dev/null; then echo "python3 is needed for JSON parsing."; exit 1; fi

echo "Monthly check on ${NODE}, $(date '+%Y-%m-%d %H:%M')"
echo "-----------------------------------------------------------------"

# --- pools: environment tag vs pool --------------------------------------------
pools=$(pvesh get /cluster/resources --type vm --output-format json 2>/dev/null | python3 -c '
import json, sys
envs = {"dev", "stage", "prod", "mgmt"}
for r in json.load(sys.stdin):
    if r.get("template"):
        continue
    tags = set(filter(None, (r.get("tags") or "").replace(",", ";").split(";")))
    env = sorted(tags & envs)
    pool = r.get("pool") or ""
    name = "%s %s" % (r["vmid"], r.get("name", ""))
    if len(env) > 1:
        print("WRONG  %s: several environment tags %s" % (name, env))
    elif env and not pool:
        print("NOPOOL %s: tag %s, no pool" % (name, env[0]))
    elif env and env[0] != pool:
        print("WRONG  %s: tag %s but pool %s" % (name, env[0], pool))
')
wrong=$(printf '%s\n' "$pools" | grep '^WRONG')
nopool=$(printf '%s\n' "$pools" | grep '^NOPOOL')
if [ -n "$wrong" ]; then
  report FAIL pools "guests in the wrong pool (the pipeline cannot manage them)"
  printf '%s\n' "$wrong" | sed 's/^/      /'
fi
if [ -n "$nopool" ]; then
  report WARN pools "tagged guests in no pool: no backup job, not Terraform-managed"
  printf '%s\n' "$nopool" | sed 's/^/      /'
fi
if [ -z "$wrong" ] && [ -z "$nopool" ]; then
  report OK pools "every environment-tagged guest is in its pool"
fi

# --- storage -------------------------------------------------------------------
while read -r name pct; do
  [ -z "$name" ] && continue
  if   [ "$pct" -ge "$FAIL_STORAGE_PCT" ]; then report FAIL storage "$name ${pct}% used"
  elif [ "$pct" -ge "$WARN_STORAGE_PCT" ]; then report WARN storage "$name ${pct}% used"
  else report OK storage "$name ${pct}% used"; fi
done < <(pvesh get "/nodes/${NODE}/storage" --output-format json 2>/dev/null | python3 -c '
import json, sys
for s in json.load(sys.stdin):
    if s.get("storage") in ("local", "local-lvm") and s.get("active"):
        print(s["storage"], int(round(100 * s.get("used_fraction", 0))))
')

thin=$(lvs --noheadings --separator ' ' -o data_percent,metadata_percent pve/data 2>/dev/null | xargs)
if [ -n "$thin" ]; then
  data=${thin%% *}; meta=${thin##* }
  d=${data%.*}; m=${meta%.*}
  if   [ "$d" -ge "$FAIL_STORAGE_PCT" ] || [ "$m" -ge "$FAIL_STORAGE_PCT" ]; then lvl=FAIL
  elif [ "$d" -ge "$WARN_STORAGE_PCT" ] || [ "$m" -ge "$WARN_STORAGE_PCT" ]; then lvl=WARN
  else lvl=OK; fi
  report "$lvl" storage "thin pool pve/data: data ${data}%, metadata ${meta}% (full = guests freeze)"
else
  report WARN storage "thin pool pve/data not found by lvs"
fi

# --- memory ----------------------------------------------------------------------
read -r total avail < <(free -m | awk '/^Mem:/ {print $2, $7}')
mem_pct=$(( 100 * avail / total ))
if [ "$mem_pct" -lt "$WARN_MEM_AVAIL_PCT" ]; then
  report WARN memory "${avail} MiB available of ${total} MiB (${mem_pct}%)"
else
  report OK memory "${avail} MiB available of ${total} MiB (${mem_pct}%)"
fi

# --- backups ---------------------------------------------------------------------
if ! pvesm status --storage "$BACKUP_STORAGE" 2>/dev/null | grep -q ' active '; then
  report FAIL backups "storage $BACKUP_STORAGE is not active (NAS off or unreachable?)"
else
  backups=$( {
      pvesh get /cluster/resources --type vm --output-format json 2>/dev/null
      echo '@@'
      pvesh get "/nodes/${NODE}/storage/${BACKUP_STORAGE}/content" --content backup --output-format json 2>/dev/null
    } | python3 -c "
import json, sys, time
guests_json, backups_json = sys.stdin.read().split('@@', 1)
guests = [g for g in json.loads(guests_json) if g.get('pool')]   # templates too (20001 is backed up)
newest = {}
for b in json.loads(backups_json):
    vmid = b.get('vmid')
    if vmid is not None:
        newest[vmid] = max(newest.get(vmid, 0), b.get('ctime', 0))
now = time.time()
for g in sorted(guests, key=lambda g: g['vmid']):
    t = newest.get(g['vmid'])
    hours = -1 if t is None else int((now - t) / 3600)
    print(g['vmid'], g.get('name', ''), g['pool'], hours)
")
  while read -r vmid name pool hours; do
    [ -z "$vmid" ] && continue
    if   [ "$hours" -lt 0 ]; then report FAIL backups "$vmid $name ($pool): no backup on $BACKUP_STORAGE"
    elif [ "$hours" -ge "$FAIL_BACKUP_HOURS" ]; then report FAIL backups "$vmid $name ($pool): newest backup ${hours}h old"
    elif [ "$hours" -ge "$WARN_BACKUP_HOURS" ]; then report WARN backups "$vmid $name ($pool): newest backup ${hours}h old"
    else report OK backups "$vmid $name ($pool): ${hours}h old"; fi
  done <<< "$backups"
fi

# --- versions --------------------------------------------------------------------
vers=$(pveversion -v | grep -E '^(pve-manager|pve-container):' | tr '\n' ' ')
report OK versions "${vers}"

echo "-----------------------------------------------------------------"
if [ "$FAILS" -gt 0 ]; then
  echo "$FAILS FAIL(s). Fix or explain each before closing the round."
  exit 1
fi
echo "No FAILs. Explain any WARN, then the round is done."
EOF
bash -n /root/monthly-check.sh && echo "syntax OK"
/root/monthly-check.sh