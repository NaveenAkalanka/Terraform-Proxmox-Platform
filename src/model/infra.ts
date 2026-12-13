/**
 * Typed access to the infrastructure model generated from the Terraform code
 * (scripts/build-model.ts → infra.generated.json, files.generated.json).
 */
import infraJson from './infra.generated.json';
import filesJson from './files.generated.json';
import type { Env, InfraModel, Machine, RepoFile } from './types';

export * from './types';

export const infra = infraJson as unknown as InfraModel;
export const repoFiles = filesJson as unknown as RepoFile[];

export const machines: Machine[] = infra.machines;

/** Machines of one environment, or all of them. Sorted by VMID like Proxmox's tree. */
export function machinesFor(env: Env | 'all'): Machine[] {
  return machines.filter((m) => env === 'all' || m.env === env).sort((a, b) => a.vmid - b.vmid);
}

export function machineById(id: string): Machine | undefined {
  return machines.find((m) => m.id === id);
}

export function fileByPath(path: string): RepoFile | undefined {
  return repoFiles.find((f) => f.path === path);
}

/** Files to show for an environment filter: env folders matching, plus everything shared (CI, READMEs, modules). */
export function filesFor(env: Env | 'all'): RepoFile[] {
  return repoFiles.filter((f) => env === 'all' || !f.env || f.env === env);
}

/** The machine(s) whose block contains this line of this file (for click-in-code selection). */
export function machinesAt(path: string, line: number): Machine[] {
  return machines.filter((m) => m.source.file === path && line >= m.source.startLine && line <= m.source.endLine);
}

/**
 * The machine a click on this line means. Inside a block: that machine (for a
 * for_each block, the one whose key is on the line, else the first). Outside any
 * block: a line naming a for_each key (the map entry in locals) selects that machine.
 */
export function machineForLine(path: string, line: number, text: string): Machine | undefined {
  const inFile = machines.filter((m) => m.source.file === path);
  const byKey = inFile.find((m) => m.source.forEachKey && text.includes(`"${m.source.forEachKey}"`));
  if (byKey) return byKey;
  return machinesAt(path, line)[0];
}

/** Lines in a file that select a machine when clicked. */
export function selectableLines(path: string, lines: string[]): Set<number> {
  const out = new Set<number>();
  for (const m of machines.filter((x) => x.source.file === path)) {
    for (let n = m.source.startLine; n <= m.source.endLine; n++) out.add(n);
    if (m.source.forEachKey) lines.forEach((l, i) => l.includes(`"${m.source.forEachKey}"`) && out.add(i + 1));
  }
  return out;
}

export interface Totals { guests: number; vms: number; cts: number; cores: number; memoryMb: number; diskGb: number }

/** Allocations as declared in the code (no capacity is claimed: the node's hardware is not in the code). */
export function totals(list: Machine[]): Totals {
  return list.reduce<Totals>(
    (t, m) => ({
      guests: t.guests + 1,
      vms: t.vms + (m.type === 'VM' ? 1 : 0),
      cts: t.cts + (m.type === 'LXC' ? 1 : 0),
      cores: t.cores + m.cores.value,
      memoryMb: t.memoryMb + m.memoryMb.value,
      diskGb: t.diskGb + m.diskGb.value,
    }),
    { guests: 0, vms: 0, cts: 0, cores: 0, memoryMb: 0, diskGb: 0 },
  );
}

export function formatMemory(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GiB` : `${mb} MiB`;
}
