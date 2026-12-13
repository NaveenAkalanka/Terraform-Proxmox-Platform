import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Box, Code2, Lock, Monitor, Server, X } from 'lucide-react';
import { infra, machinesFor, totals, formatMemory } from '../../model/infra';
import { ENVS, type Derived, type Machine } from '../../model/types';
import { useAppState } from '../../state/AppState';
import { usePrefersReducedMotion } from '../../hooks/useMedia';
import { useApply } from '../../state/ApplyState';
import { BUILD_MODE_LABEL, ipLabel } from './labels';

// ------------------------------------------------------------ simulated load

/** Deterministic per-machine pseudo random in [0,1). */
function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

interface Load { cpu: number; mem: number; disk: number }

/** Simulated load: a seeded baseline that drifts gently. Not measured, and labelled as such. */
function useSimulatedLoad(m: Machine, on: boolean): Load {
  const reduced = usePrefersReducedMotion();
  const base = (): Load => on
    ? { cpu: 6 + rand(m.vmid) * 38, mem: 32 + rand(m.vmid + 1) * 44, disk: 18 + rand(m.vmid + 2) * 50 }
    : { cpu: 0, mem: 0, disk: 18 + rand(m.vmid + 2) * 50 };
  const [load, setLoad] = useState<Load>(base);

  useEffect(() => {
    setLoad(base());
    if (reduced || !on) return;
    let tick = 0;
    const id = window.setInterval(() => {
      tick++;
      setLoad((l) => ({
        cpu: Math.min(92, Math.max(3, l.cpu + (rand(m.vmid * 7 + tick) - 0.5) * 14)),
        mem: Math.min(90, Math.max(20, l.mem + (rand(m.vmid * 11 + tick) - 0.5) * 4)),
        disk: l.disk,
      }));
    }, 2400);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, reduced, on]);
  return load;
}

// ------------------------------------------------------------ pieces

const SEGMENTS = 20;

function SegmentMeter({ label, detail, percent }: { label: string; detail: string; percent: number }) {
  const lit = Math.round((percent / 100) * SEGMENTS);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="font-label text-[12px] font-semibold uppercase tracking-[0.08em] text-[#b9c0c6]">{label}</span>
        <span className="font-mono text-[11.5px] text-fg">
          {detail} <span className="text-muted">· {Math.round(percent)}%</span>
        </span>
      </div>
      <div
        role="meter"
        aria-label={`${label} (simulated)`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        aria-valuetext={`${Math.round(percent)} percent of ${detail}, simulated`}
        className="grid gap-[2px]"
        style={{ gridTemplateColumns: `repeat(${SEGMENTS}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const on = i < lit;
          const color = i >= 17 ? 'var(--color-err)' : i >= 13 ? 'var(--color-warn)' : 'var(--color-ok)';
          return <span key={i} className={`seg h-2 rounded-[1px] ${on ? 'seg-on' : ''}`} style={on ? ({ '--seg': color } as CSSProperties) : undefined} />;
        })}
      </div>
    </div>
  );
}

function DerivedTag({ d }: { d: Derived<unknown> }) {
  if (d.from !== 'fallback') return null;
  return (
    <span
      title={d.note}
      className="ml-1.5 rounded-[2px] border border-warn/40 px-1 py-px align-middle font-label text-[10px] font-semibold uppercase tracking-[0.06em] text-warn"
    >
      derived<span className="sr-only">: {d.note}</span>
    </span>
  );
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-x-3 py-[3px]">
      <dt className="text-[12.5px] text-muted">{k}</dt>
      <dd className="min-w-0 text-[13px] text-fg">{children}</dd>
    </div>
  );
}

// ------------------------------------------------------------ panels

function MachineSummary({ m, onViewCode }: { m: Machine; onViewCode?: () => void }) {
  const { selectMachine, openFile } = useAppState();
  const status = useApply().machineStatus(m);
  const running = status === 'running';
  const exists = status === 'running' || status === 'stopped';
  const load = useSimulatedLoad(m, running);
  const Icon = m.type === 'VM' ? Monitor : Box;
  const file = m.source.file.split('/').pop();

  return (
    <>
      <header className="flex items-center gap-2.5 border-b border-line px-4 py-2.5">
        <span aria-hidden className={`led size-2.5 shrink-0 ${running ? 'led-ok' : status === 'creating' ? 'led-warn led-fast' : ''}`} />
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        <h2 className="min-w-0 truncate font-label text-[16px] font-semibold">
          <span className="font-mono text-[13px] font-normal text-accent-soft">{m.vmid}</span> {m.name}
        </h2>
        <span className={`shrink-0 text-[12px] ${running ? 'text-ok' : status === 'creating' ? 'text-warn' : 'text-muted'} max-[480px]:sr-only`}>{status === 'absent' ? 'not created' : status}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {onViewCode && (
            <button type="button" onClick={onViewCode} className="inline-flex items-center gap-1.5 rounded border border-line px-2 py-1 text-[12.5px] hover:border-muted">
              <Code2 aria-hidden className="size-3.5 text-accent" /> Code
            </button>
          )}
          <button type="button" onClick={() => selectMachine(null)} aria-label="Close summary" className="grid size-8 place-items-center rounded text-muted hover:bg-panel-3 hover:text-fg">
            <X aria-hidden className="size-4" />
          </button>
        </div>
      </header>

      <div className="grid gap-x-6 gap-y-4 px-4 py-3 @[560px]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="space-y-3">
          <SegmentMeter label="CPU" detail={`${m.cores.value} vCPU`} percent={load.cpu} />
          <SegmentMeter label="Memory" detail={formatMemory(m.memoryMb.value)} percent={load.mem} />
          <SegmentMeter label="Disk" detail={`${m.diskGb.value} GB`} percent={exists ? load.disk : 0} />
          <p className="text-[11.5px] text-muted">
            {exists ? 'Sizes come from the code. Load is simulated.' : 'Declared in the code, not created yet. Run apply to build it.'}
          </p>
        </div>
        <dl>
          <Row k="Node / pool">{infra.node} · <span className="text-accent-soft">{m.pool}</span></Row>
          <Row k="OS">{m.os.value}<DerivedTag d={m.os} /></Row>
          <Row k="IPv4"><span className="font-mono text-[12.5px]">{ipLabel(m)}</span><DerivedTag d={m.ip} /></Row>
          <Row k="Built as">{BUILD_MODE_LABEL[m.buildMode]}</Row>
          <Row k="Protection">
            {m.protection ? <span className="inline-flex items-center gap-1 text-accent-soft"><Lock aria-hidden className="size-3.5" /> on</span> : <span className="text-muted">off</span>}
            <span className="text-muted"> · boot {m.onBoot.value ? 'on' : 'off'}</span>
          </Row>
          <Row k="Tags">
            <span className="flex flex-wrap gap-1">
              {m.tags.map((t) => (
                <span key={t} className="rounded-[2px] bg-panel-3 px-1.5 py-px font-label text-[11.5px] font-medium text-fg/90">{t}</span>
              ))}
            </span>
          </Row>
          {m.module && (
            <Row k="Module">
              <span className="font-mono text-[12px]" title={m.module.source}>
                {m.module.source.split('/').slice(-2).join('/')} <span className="text-accent-soft">v{m.module.version}</span>
              </span>
            </Row>
          )}
          <Row k="Source">
            <button
              type="button"
              onClick={() => { openFile(m.source.file, { start: m.source.startLine, end: m.source.endLine }); onViewCode?.(); }}
              className="font-mono text-[12px] text-info underline decoration-info/40 underline-offset-2 hover:decoration-info"
            >
              {file}:{m.source.startLine}–{m.source.endLine}
            </button>
          </Row>
        </dl>
      </div>
    </>
  );
}

function NodeSummary() {
  const { env } = useAppState();
  const envs = env === 'all' ? ENVS : [env];
  const rows = envs.map((e) => ({ e, t: totals(machinesFor(e)) }));
  const all = totals(machinesFor(env));
  return (
    <>
      <header className="flex items-center gap-2.5 border-b border-line px-4 py-2.5">
        <span aria-hidden className="led led-ok size-2.5" />
        <Server aria-hidden className="size-4 text-muted" />
        <h2 className="font-label text-[16px] font-semibold">{infra.node}</h2>
        <span className="text-[12px] text-muted">Pick a machine in the rack or click its code to inspect it</span>
      </header>
      <div className="overflow-x-auto px-4 py-3">
        <table className="w-full min-w-[340px] text-left text-[12.5px]">
          <caption className="sr-only">Allocations declared in the code, per environment</caption>
          <thead className="text-muted">
            <tr className="font-label text-[11.5px] uppercase tracking-[0.08em]">
              <th className="pb-1.5 font-semibold">Pool</th>
              <th className="pb-1.5 text-right font-semibold">Guests</th>
              <th className="pb-1.5 text-right font-semibold">vCPU</th>
              <th className="pb-1.5 text-right font-semibold">Memory</th>
              <th className="pb-1.5 text-right font-semibold">Disk</th>
            </tr>
          </thead>
          <tbody className="font-mono text-[12px]">
            {rows.map(({ e, t }) => (
              <tr key={e} className="border-t border-line/70">
                <td className="py-1.5 font-label text-[13px] text-accent-soft">{e === 'staging' ? 'stage' : e}</td>
                <td className="py-1.5 text-right">{t.vms} VM · {t.cts} CT</td>
                <td className="py-1.5 text-right">{t.cores}</td>
                <td className="py-1.5 text-right">{formatMemory(t.memoryMb)}</td>
                <td className="py-1.5 text-right">{t.diskGb} GB</td>
              </tr>
            ))}
            {rows.length > 1 && (
              <tr className="border-t border-line text-fg">
                <td className="py-1.5 font-label text-[13px] font-semibold">Total</td>
                <td className="py-1.5 text-right">{all.guests}</td>
                <td className="py-1.5 text-right">{all.cores}</td>
                <td className="py-1.5 text-right">{formatMemory(all.memoryMb)}</td>
                <td className="py-1.5 text-right">{all.diskGb} GB</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Docked summary: the selected machine, or the node's allocations when nothing is selected. */
export function SummaryPanel({ onViewCode, compactEmpty = false }: { onViewCode?: () => void; compactEmpty?: boolean }) {
  const { selected } = useAppState();
  if (!selected && compactEmpty) {
    return (
      <p className="border-t border-line bg-panel px-4 py-2.5 text-[12.5px] text-muted">
        Tap a machine to see its summary and code.
      </p>
    );
  }
  return (
    <section aria-label="Summary" aria-live="polite" className="@container max-h-[52%] shrink-0 overflow-y-auto border-t border-line bg-panel">
      {selected ? <MachineSummary key={selected.id} m={selected} onViewCode={onViewCode} /> : <NodeSummary />}
    </section>
  );
}
