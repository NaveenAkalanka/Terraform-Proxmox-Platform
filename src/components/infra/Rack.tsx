import { useEffect, useMemo, useRef } from 'react';
import { Lock } from 'lucide-react';
import { infra, machinesFor, totals, formatMemory } from '../../model/infra';
import type { Machine, Pool } from '../../model/types';
import { useAppState } from '../../state/AppState';
import { usePrefersReducedMotion } from '../../hooks/useMedia';
import { useApply, type MachineStatus } from '../../state/ApplyState';
import { POOL_ORDER, ipLabel } from './labels';

type Unit =
  | { kind: 'head'; size: 2 }
  | { kind: 'pool'; size: 1; pool: Pool; list: Machine[] }
  | { kind: 'sled'; size: 1; machine: Machine }
  | { kind: 'blank'; size: 1 };

/** One steel rail segment: a unit number and a pair of cage-nut holes per unit. */
function Rail({ firstU, size, side }: { firstU: number; size: number; side: 'l' | 'r' }) {
  return (
    <div aria-hidden className="rack-rail flex w-[22px] shrink-0 flex-col">
      {Array.from({ length: size }, (_, i) => (
        <div key={i} className="relative flex h-10 flex-col items-center justify-between py-[5px]">
          <span className="rack-hole" />
          {side === 'l' && (
            <span className="absolute top-1/2 -translate-y-1/2 font-mono text-[8.5px] leading-none text-[#8c959c]">{firstU - i}</span>
          )}
          <span className="rack-hole" />
        </div>
      ))}
    </div>
  );
}

function Ear() {
  return (
    <span aria-hidden className="rack-ear flex w-3.5 shrink-0 flex-col items-center justify-center gap-3">
      <span className="screw" />
    </span>
  );
}

function DriveBays({ diskGb }: { diskGb: number }) {
  const bays = Math.min(4, Math.max(1, Math.ceil(diskGb / 8)));
  return (
    <span aria-hidden className="hidden shrink-0 gap-[3px] @md:flex" title={`${diskGb} GB disk`}>
      {Array.from({ length: 4 }, (_, i) => (
        <span
          key={i}
          className={`relative h-[22px] w-[9px] rounded-[1.5px] ${i < bays ? 'bg-[#1a1d20] shadow-[inset_0_1px_1px_rgba(0,0,0,0.9),0_1px_0_rgba(255,255,255,0.06)]' : 'bg-[#2a2f33]/60'}`}
        >
          {i < bays && <span className="absolute bottom-[3px] left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-ok/80" />}
        </span>
      ))}
    </span>
  );
}

const STATUS_WORD: Record<MachineStatus, string> = { running: 'running', stopped: 'stopped', creating: 'creating', absent: 'not created' };

/** An empty unit where a machine will go: the code declares it, Terraform has not created it yet. */
function EmptyBay({ m, selected, onSelect }: { m: Machine; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      data-machine={m.id}
      data-selected={selected}
      aria-pressed={selected}
      aria-label={`${m.name}, ${m.vmid}, not created yet`}
      onClick={onSelect}
      className="sled relative flex h-full w-full items-center gap-2.5 bg-[#0d0f10] px-2.5 text-left shadow-[inset_0_2px_6px_rgba(0,0,0,0.9)]"
    >
      <span aria-hidden className="absolute inset-[5px] rounded-[2px] border border-dashed border-[#353c41]" />
      {/* lines the VMID and name up with the sleds around it (ear + LEDs + type columns) */}
      <span aria-hidden className="w-[49px] shrink-0" />
      <span className="relative w-[42px] shrink-0 font-mono text-[12px] text-[#7b858c]">{m.vmid}</span>
      <span className="relative min-w-0 truncate font-label text-[14px] text-[#859098]">{m.name}</span>
      <span className="relative ml-auto shrink-0 pr-2 font-label text-[11px] uppercase tracking-[0.1em] text-[#7b858c]">not created</span>
    </button>
  );
}

function Sled({ m, status, selected, onSelect, blinkDelay }: { m: Machine; status: MachineStatus; selected: boolean; onSelect: () => void; blinkDelay: number }) {
  if (status === 'absent') return <EmptyBay m={m} selected={selected} onSelect={onSelect} />;
  const on = status === 'running';
  const creating = status === 'creating';
  const typeLabel = m.type === 'VM' ? 'VM' : 'CT';
  return (
    <button
      type="button"
      data-machine={m.id}
      data-selected={selected}
      aria-pressed={selected}
      aria-label={`${m.name}, ${m.type === 'VM' ? 'virtual machine' : 'container'} ${m.vmid}, ${STATUS_WORD[status]}${m.protection ? ', protected' : ''}`}
      onClick={onSelect}
      className={`sled faceplate relative flex h-full w-full items-stretch text-left ${m.type === 'LXC' ? 'faceplate-ct' : ''} ${status === 'stopped' ? 'faceplate-off' : ''} ${creating ? 'sled-enter' : ''}`}
    >
      <Ear />
      <span className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5">
        <span aria-hidden className="flex shrink-0 flex-col items-center gap-[5px]">
          <span className={`led size-[7px] ${on ? 'led-ok' : creating ? 'led-warn led-fast' : ''}`} />
          <span
            className={`led size-[5px] ${on ? 'led-act led-blink' : creating ? 'led-act led-fast' : ''}`}
            style={on ? { animationDelay: `${blinkDelay}ms` } : undefined}
          />
        </span>
        <span aria-hidden className="w-[18px] shrink-0 font-label text-[10.5px] font-semibold tracking-[0.06em] text-[#9aa3aa]">{typeLabel}</span>
        <span className="w-[42px] shrink-0 font-mono text-[12px] text-[#d3d8dc] [text-shadow:0_1px_0_rgba(0,0,0,0.8)]">{m.vmid}</span>
        <span className={`min-w-0 truncate font-label text-[14.5px] font-medium ${selected ? 'text-white' : 'text-[#e6e9eb]'}`}>{m.name}</span>
        <span aria-hidden className="vents hidden h-[18px] min-w-3 flex-1 @sm:block" />
        {creating
          ? <span className="shrink-0 font-label text-[11px] font-semibold uppercase tracking-[0.1em] text-warn">creating</span>
          : <span className="hidden shrink-0 font-mono text-[11px] text-[#aab2b8] @lg:inline">{ipLabel(m)}</span>}
        <DriveBays diskGb={m.diskGb.value} />
        {m.protection && <Lock aria-hidden className="size-3.5 shrink-0 text-accent-soft" />}
        <span aria-hidden className="flex-1 @sm:hidden" />
      </span>
      <Ear />
    </button>
  );
}

function PoolPanel({ pool, list }: { pool: Pool; list: Machine[] }) {
  const t = totals(list);
  return (
    <div className="flex h-full items-center gap-3 border-y border-black/60 bg-[#16191b] px-3">
      <span className="tape rounded-[2px] px-2 py-[3px] font-label text-[12.5px] font-semibold uppercase leading-none tracking-[0.1em]">
        {pool.id}
      </span>
      <span className="min-w-0 truncate text-[12.5px] text-[#aeb5bb]">{pool.comment}</span>
      <span className="ml-auto shrink-0 font-mono text-[11px] text-[#9aa3aa]">
        {t.vms} VM · {t.cts} CT
      </span>
    </div>
  );
}

function HeadUnit({ list }: { list: Machine[] }) {
  const t = totals(list);
  const { machineStatus, running } = useApply();
  const up = list.filter((m) => { const s = machineStatus(m); return s === 'running' || s === 'stopped'; }).length;
  return (
    <div className="faceplate flex h-full items-center gap-3 px-3 py-2.5">
      <span aria-hidden className="flex flex-col items-center gap-1">
        <span className="led led-ok size-2.5" />
        <span className="font-label text-[9px] font-semibold tracking-[0.12em] text-[#9aa3aa]">PWR</span>
      </span>
      <div className="shrink-0">
        <p className="plate rounded-[2px] px-2.5 py-1 font-label text-[14px] font-semibold tracking-[0.04em]">{infra.node}</p>
        <p className="mt-1 hidden font-label text-[10.5px] tracking-[0.08em] text-[#9aa3aa] uppercase @sm:block">Hypervisor node</p>
      </div>
      <div className="lcd flex min-w-0 flex-1 flex-wrap content-center gap-x-3 gap-y-0.5 self-stretch overflow-hidden rounded-[3px] px-2.5 py-2 font-mono text-[11px] leading-[1.3]">
        {running && <span className="whitespace-nowrap text-warn">APPLYING</span>}
        <span className="whitespace-nowrap">{up}/{t.guests}<span className="hidden @sm:inline"> GUESTS</span> UP</span>
        <span className="hidden whitespace-nowrap @sm:inline">{t.vms} VM · {t.cts} CT</span>
        <span className="whitespace-nowrap">{t.cores} vCPU</span>
        <span className="hidden whitespace-nowrap @md:inline">{formatMemory(t.memoryMb)} RAM</span>
        <span className="hidden whitespace-nowrap @md:inline">{t.diskGb} GB DISK</span>
      </div>
      <span aria-hidden className="grille hidden h-14 w-16 shrink-0 rounded-[2px] @md:block" />
    </div>
  );
}

/** Front elevation of the rack: a 2U node head unit, then one labelled shelf per pool with a 1U sled per guest. */
export function Rack() {
  const { env, selected, selectMachine, selectionSource } = useAppState();
  const { machineStatus } = useApply();
  const reduced = usePrefersReducedMotion();
  const root = useRef<HTMLDivElement>(null);

  const units = useMemo<Unit[]>(() => {
    const list = machinesFor(env);
    const out: Unit[] = [{ kind: 'head', size: 2 }];
    for (const id of POOL_ORDER) {
      const pool = infra.pools.find((p) => p.id === id);
      const members = list.filter((m) => m.pool === id);
      if (!pool || members.length === 0) continue;
      out.push({ kind: 'pool', size: 1, pool, list: members });
      for (const m of members) out.push({ kind: 'sled', size: 1, machine: m });
    }
    out.push({ kind: 'blank', size: 1 });
    return out;
  }, [env]);

  const all = machinesFor(env);
  const totalU = units.reduce((s, u) => s + u.size, 0);

  // Keep the selected sled in view: after a click in the code, and after the summary opens and shrinks the rack.
  useEffect(() => {
    if (!selected) return;
    const id = requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLElement>(`[data-machine="${CSS.escape(selected.id)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: reduced || selectionSource !== 'code' ? 'auto' : 'smooth' }),
    );
    return () => cancelAnimationFrame(id);
  }, [selected, selectionSource, reduced]);

  let u = totalU;
  return (
    <div ref={root} className="rack-interior px-3 py-4 sm:px-4">
      <div className="mx-auto max-w-[760px] rounded-[3px] bg-[#070808] p-[3px] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.9)]">
        <ul aria-label={`Rack: ${all.length} guests on ${infra.node}`} className="flex flex-col">
          {units.map((unit, i) => {
            const firstU = u;
            u -= unit.size;
            const key = unit.kind === 'sled' ? unit.machine.id : unit.kind === 'pool' ? `pool-${unit.pool.id}` : `${unit.kind}-${i}`;
            return (
              <li key={key} className="flex" style={{ height: `${unit.size * 2.5}rem` }}>
                <Rail firstU={firstU} size={unit.size} side="l" />
                <div className="@container relative min-w-0 flex-1 border-x border-black/70">
                  {unit.kind === 'head' && <HeadUnit list={all} />}
                  {unit.kind === 'pool' && <PoolPanel pool={unit.pool} list={unit.list} />}
                  {unit.kind === 'sled' && (
                    <Sled
                      m={unit.machine}
                      status={machineStatus(unit.machine)}
                      selected={selected?.id === unit.machine.id}
                      onSelect={() => selectMachine(selected?.id === unit.machine.id ? null : unit.machine, 'infra')}
                      blinkDelay={(unit.machine.vmid * 397) % 2800}
                    />
                  )}
                  {unit.kind === 'blank' && <div aria-hidden className="grille h-full opacity-70" />}
                </div>
                <Rail firstU={firstU} size={unit.size} side="r" />
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
