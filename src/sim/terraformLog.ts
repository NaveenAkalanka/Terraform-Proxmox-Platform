/**
 * Simulated Terraform output, generated from the parsed model. Every name, ID and value
 * printed here comes from the code; timings and the runner chatter are simulated.
 */
import { infra, machineById } from '../model/infra';
import type { Machine, PlannedResource, Stack } from '../model/types';

export type Tone = 'cmd' | 'add' | 'ok' | 'muted' | 'head' | 'warn' | 'err' | 'plain' | 'import';
export interface LogLine { text: string; tone?: Tone }

const L = (text: string, tone: Tone = 'plain'): LogLine => ({ text, tone });

/** Resource state used to decide what a plan would do. */
export type Presence = (address: string) => boolean;

// ------------------------------------------------------------------ init

export function initLines(stack: Stack): LogLine[] {
  const out: LogLine[] = [
    L('Initializing the backend...', 'head'),
    L(''),
    L('Successfully configured the backend "http"! Terraform will automatically'),
    L('use this backend unless the backend configuration changes.'),
  ];
  if (stack.modules.length) {
    out.push(L('Initializing modules...', 'head'));
    for (const m of stack.modules) {
      out.push(L(`Downloading ${m.source} ${m.version} for ${m.name}...`));
      out.push(L(`- ${m.name} in .terraform/modules/${m.name}`));
    }
  }
  out.push(
    L('Initializing provider plugins...', 'head'),
    L('- Reusing previous version of bpg/proxmox from the dependency lock file'),
    L(`- Installing bpg/proxmox v${infra.providerVersion}...`),
    L(`- Installed bpg/proxmox v${infra.providerVersion} (signed by a HashiCorp partner)`),
    L(''),
    L('Terraform has been successfully initialized!', 'ok'),
  );
  return out;
}

// ------------------------------------------------------------------ plan

function hclValue(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => JSON.stringify(x)).join(', ')}]`;
  return typeof v === 'string' ? JSON.stringify(v) : String(v);
}

/** Lines of a `+ resource` body, as `[key, value]` or nested blocks `[block, entries]`. */
type Entry = [string, unknown] | [string, Entry[], 'block'];

function machineEntries(m: Machine, inner: string): Entry[] {
  if (inner === 'proxmox_virtual_environment_container') {
    return [
      ['id', '(known after apply)'], ['node_name', infra.node], ['vm_id', m.vmid], ['pool_id', m.pool],
      ['tags', m.tags], ['started', m.started.value], ['start_on_boot', m.onBoot.value], ['protection', m.protection],
      ['cpu', [['cores', m.cores.value]], 'block'],
      ['memory', [['dedicated', m.memoryMb.value]], 'block'],
      ['disk', [['size', m.diskGb.value]], 'block'],
      ['initialization', [['hostname', m.name], ['ip_config', [['ipv4', [['address', m.ip.value]], 'block']], 'block']], 'block'],
      ['operating_system', [['template_file_id', m.image ?? '(known after apply)']], 'block'],
    ];
  }
  const vm: Entry[] = [
    ['id', '(known after apply)'], ['name', m.name], ['node_name', infra.node], ['vm_id', m.vmid], ['pool_id', m.pool],
    ['tags', m.tags], ['on_boot', m.onBoot.value],
    ['cpu', [['cores', m.cores.value]], 'block'],
    ['memory', [['dedicated', m.memoryMb.value]], 'block'],
  ];
  if (m.buildMode.startsWith('clone')) vm.push(['clone', [['vm_id', '(known after apply)']], 'block']);
  vm.push(['disk', [['size', m.diskGb.value], ...(m.image ? [['import_from', m.image] as Entry] : [])], 'block']);
  if (m.ip.from !== 'fallback') vm.push(['initialization', [['ip_config', [['ipv4', [['address', m.ip.value]], 'block']], 'block']], 'block']);
  return vm;
}

function renderEntries(entries: Entry[], indent: number, sign: string): LogLine[] {
  const pad = ' '.repeat(indent);
  const keys = entries.filter((e) => e.length === 2).map((e) => e[0].length);
  const width = keys.length ? Math.max(...keys) : 0;
  const out: LogLine[] = [];
  for (const e of entries) {
    if (e.length === 3) {
      out.push(L(`${pad}${sign} ${e[0]} {`, sign === '+' ? 'add' : 'plain'));
      out.push(...renderEntries(e[1], indent + 4, sign));
      out.push(L(`${pad}  }`, sign === '+' ? 'add' : 'plain'));
    } else {
      const v = e[1] === '(known after apply)' ? '(known after apply)' : hclValue(e[1]);
      out.push(L(`${pad}${sign} ${e[0].padEnd(width)} = ${v}`, sign === '+' ? 'add' : 'plain'));
    }
  }
  return out;
}

function resourceBlockName(r: PlannedResource): { type: string; name: string } {
  const last = r.address.replace(/\[[^\]]*\]$/, '').split('.');
  return { type: last[last.length - 2], name: last[last.length - 1] };
}

export function planResourceLines(r: PlannedResource): LogLine[] {
  const { type, name } = resourceBlockName(r);
  const m = r.machineId ? machineById(r.machineId) : undefined;
  if (r.imported) {
    return [
      L(`  # ${r.address} will be imported`, 'import'),
      L(`    resource "${type}" "${name}" {`),
      L(`        id        = "${infra.node}/${m?.vmid ?? ''}"`),
      L(`        name      = "${m?.name ?? name}"`),
      L(`        node_name = "${infra.node}"`),
      L(`        vm_id     = ${m?.vmid ?? '(known after apply)'}`),
      L('        # (unchanged attributes hidden)', 'muted'),
      L('    }'),
      L(''),
    ];
  }
  let entries: Entry[];
  if (m && (type === 'proxmox_virtual_environment_container' || type === 'proxmox_virtual_environment_vm')) entries = machineEntries(m, type);
  else if (r.address.includes('.proxmox_virtual_environment_firewall_')) {
    const owner = machineOfModuleResource(r);
    entries = [['id', '(known after apply)'], ['node_name', infra.node], ['container_id', owner?.vmid ?? '(known after apply)']];
    if (type.endsWith('_options')) entries.push(['enabled', true], ['input_policy', 'DROP'], ['output_policy', 'ACCEPT']);
  } else entries = [['id', '(known after apply)'], ...r.attrs.map(([k, v]) => [k, JSON.parse(v)] as Entry)];
  return [
    L(`  # ${r.address} will be created`, 'head'),
    L(`  + resource "${type}" "${name}" {`, 'add'),
    ...renderEntries(entries, 6, '+'),
    L('    }', 'add'),
    L(''),
  ];
}

function machineOfModuleResource(r: PlannedResource): Machine | undefined {
  const prefix = r.address.slice(0, r.address.indexOf('.proxmox_'));
  for (const s of infra.stacks) for (const x of s.resources) {
    if (x.machineId && x.address.startsWith(prefix + '.')) return machineById(x.machineId);
  }
  return undefined;
}

export interface PlanCounts { add: number; imp: number }

export function planCounts(stack: Stack, present: Presence): PlanCounts {
  const pending = stack.resources.filter((r) => !present(r.address));
  return { add: pending.filter((r) => !r.imported).length, imp: pending.filter((r) => r.imported).length };
}

export function planLines(stack: Stack, present: Presence, detailed: boolean): LogLine[] {
  const out: LogLine[] = [];
  for (const d of stack.dataSources) {
    out.push(L(`${d}: Reading...`));
    out.push(L(`${d}: Read complete after 1s`));
  }
  for (const r of stack.resources.filter((x) => present(x.address))) {
    out.push(L(`${r.address}: Refreshing state...`, 'muted'));
  }
  const pending = stack.resources.filter((r) => !present(r.address));
  out.push(L(''));
  if (!pending.length) {
    out.push(L('No changes. Your infrastructure matches the configuration.', 'ok'));
    out.push(L(''));
    out.push(L('Terraform has compared your real infrastructure against your configuration'));
    out.push(L('and found no differences, so no changes are needed.'));
    return out;
  }
  out.push(L('Terraform used the selected providers to generate the following execution'));
  out.push(L('plan. Resource actions are indicated with the following symbols:'));
  out.push(L('  + create', 'add'));
  out.push(L(''));
  out.push(L('Terraform will perform the following actions:'));
  out.push(L(''));
  if (detailed) for (const r of pending) out.push(...planResourceLines(r));
  else for (const r of pending) out.push(L(`  # ${r.address} will be ${r.imported ? 'imported' : 'created'}`, r.imported ? 'import' : 'add'));
  if (!detailed) out.push(L(''));
  const c = planCounts(stack, present);
  out.push(L(`Plan: ${c.imp ? `${c.imp} to import, ` : ''}${c.add} to add, 0 to change, 0 to destroy.`, 'head'));
  return out;
}

// ------------------------------------------------------------------ apply timeline

export interface ApplyEvent {
  /** ms from the start of the run */
  at: number;
  line?: LogLine;
  /** resource state change */
  address?: string;
  state?: 'creating' | 'created';
  stackId?: string;
}

/** Real dependency order, coarsely: pools and files before jobs and memberships, machines last. */
function rank(r: PlannedResource): number {
  if (r.type === 'proxmox_virtual_environment_pool') return 0;
  if (r.type === 'proxmox_download_file' || r.type === 'proxmox_virtual_environment_file') return 1;
  if (r.machineId) return 3;
  if (r.address.includes('.proxmox_virtual_environment_firewall_')) return 4;
  return 2;
}

/** Deterministic jitter so each resource always takes the same (fake) time. */
function jitter(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

function durationMs(r: PlannedResource): number {
  const j = jitter(r.address);
  if (r.imported) return 500 + j * 300;
  if (r.type === 'proxmox_virtual_environment_vm') return 2200 + j * 1600;
  if (r.type === 'proxmox_virtual_environment_container') return 1500 + j * 1200;
  if (r.type === 'proxmox_download_file') return 1800 + j * 1400;
  return 350 + j * 400;
}

/** Display seconds for a real duration: a minute of apply plays in a few seconds. */
const shown = (ms: number) => Math.max(1, Math.round(ms / 110));

/**
 * The full `terraform apply` of these stacks, from an empty state for them.
 * Terraform runs up to 10 operations in parallel; this plays at most 4 to stay readable.
 */
export function applyTimeline(stacks: Stack[], present: Presence): { events: ApplyEvent[]; total: number } {
  const events: ApplyEvent[] = [];
  let t = 0;
  const push = (line: LogLine, gap = 45, extra: Partial<ApplyEvent> = {}) => { t += gap; events.push({ at: t, line, ...extra }); };

  for (const stack of stacks) {
    push(L(`$ cd ${stack.path}`, 'cmd'), 120);
    push(L('$ terraform init -reconfigure', 'cmd'));
    for (const l of initLines(stack)) push(l, 18);
    push(L('$ terraform apply -auto-approve', 'cmd'), 160);
    for (const l of planLines(stack, present, false)) push(l, 22);

    const pending = stack.resources.filter((r) => !present(r.address)).sort((a, b) => rank(a) - rank(b));
    if (!pending.length) { push(L(''), 60); continue; }
    push(L(''), 200);

    // Simple scheduler: 4 lanes, dependency ranks start after the previous rank finished.
    const lanes = [t, t, t, t];
    let rankDone = t;
    let currentRank = -1;
    let rankEnd = t;
    for (const r of pending) {
      const rk = rank(r);
      if (rk !== currentRank) { rankDone = Math.max(rankDone, rankEnd); currentRank = rk; for (let i = 0; i < 4; i++) lanes[i] = Math.max(lanes[i], rankDone); }
      const lane = lanes.indexOf(Math.min(...lanes));
      const start = lanes[lane] + 90;
      const d = durationMs(r);
      const end = start + d;
      lanes[lane] = end;
      rankEnd = Math.max(rankEnd, end);
      const verb = r.imported ? 'Importing' : 'Creating';
      events.push({ at: start, line: L(`${r.address}: ${verb}...`), address: r.address, state: 'creating', stackId: stack.id });
      for (let s = 1000; s < d; s += 1000) events.push({ at: start + s, line: L(`${r.address}: Still ${verb.toLowerCase()}... [${shown(s)}s elapsed]`, 'muted') });
      const id = r.machineId ? machineById(r.machineId)?.vmid : undefined;
      events.push({
        at: end,
        line: L(`${r.address}: ${r.imported ? 'Import' : 'Creation'} complete after ${shown(d)}s${id !== undefined ? ` [id=${id}]` : ''}`, 'ok'),
        address: r.address, state: 'created', stackId: stack.id,
      });
    }
    t = Math.max(...lanes) + 250;
    const c = { add: pending.filter((r) => !r.imported).length, imp: pending.filter((r) => r.imported).length };
    events.push({ at: t, line: L('') });
    t += 40;
    events.push({ at: t, line: L(`Apply complete! Resources: ${c.imp ? `${c.imp} imported, ` : ''}${c.add} added, 0 changed, 0 destroyed.`, 'ok') });
    if (stack.outputs.length) {
      t += 60;
      events.push({ at: t, line: L('') });
      events.push({ at: t, line: L('Outputs:', 'head') });
      for (const o of stack.outputs) events.push({ at: t, line: L(`${o} = { ... } # values omitted in this simulation`, 'muted') });
    }
  }
  events.sort((a, b) => a.at - b.at);
  return { events, total: t + 200 };
}
