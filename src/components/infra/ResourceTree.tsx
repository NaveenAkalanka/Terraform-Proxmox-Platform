import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Building2, ChevronRight, Layers, Lock, Monitor, Server } from 'lucide-react';
import { infra, machinesFor } from '../../model/infra';
import { useAppState } from '../../state/AppState';
import { usePrefersReducedMotion } from '../../hooks/useMedia';
import { useApply, type MachineStatus } from '../../state/ApplyState';
import { POOL_ORDER } from './labels';

function StatusDot({ s }: { s: MachineStatus }) {
  const cls = s === 'running' ? 'bg-ok' : s === 'creating' ? 'bg-warn led-fast' : s === 'stopped' ? 'bg-[#5c656c]' : 'bg-transparent border border-[#5c656c]';
  return <span aria-hidden className={`absolute -right-0.5 -bottom-0.5 size-[7px] rounded-full ring-2 ring-panel-2 ${cls}`} />;
}

/** Proxmox-style resource tree: Datacenter > node > pools > guests. */
export function ResourceTree() {
  const { env, selected, selectMachine, selectionSource } = useAppState();
  const { machineStatus } = useApply();
  const reduced = usePrefersReducedMotion();
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const list = machinesFor(env);

  useEffect(() => {
    if (!selected || selectionSource !== 'code') return;
    root.current?.querySelector<HTMLElement>(`[data-machine="${CSS.escape(selected.id)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [selected, selectionSource, reduced]);

  const toggle = (id: string) => setClosed((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const rowBase = 'flex w-full items-center gap-1.5 py-[3px] pr-3 text-left text-[13px]';
  const branch = (id: string, depth: number, children: ReactNode) => (
    <button type="button" aria-expanded={!closed.has(id)} onClick={() => toggle(id)} className={`${rowBase} hover:bg-panel-3/60`} style={{ paddingLeft: `${0.5 + depth}rem` }}>
      <ChevronRight aria-hidden className={`size-3.5 shrink-0 text-muted transition-transform ${closed.has(id) ? '' : 'rotate-90'}`} />
      {children}
    </button>
  );

  return (
    <div ref={root} className="py-2">
      <ul aria-label="Resource tree" className="min-w-max">
        <li>
          {branch('dc', 0, <><Building2 aria-hidden className="size-4 text-muted" /> Datacenter</>)}
          {!closed.has('dc') && (
            <ul role="group">
              <li>
                {branch('node', 1, <><span className="relative"><Server aria-hidden className="size-4 text-fg/80" /><StatusDot s="running" /></span>{infra.node}</>)}
                {!closed.has('node') && (
                  <ul role="group">
                    {POOL_ORDER.map((pid) => {
                      const pool = infra.pools.find((p) => p.id === pid);
                      const members = list.filter((m) => m.pool === pid);
                      if (!pool || members.length === 0) return null;
                      return (
                        <li key={pid}>
                          {branch(pid, 2, <><Layers aria-hidden className="size-4 text-accent" /><span>{pid}</span><span className="truncate text-[12px] text-muted">{pool.comment}</span></>)}
                          {!closed.has(pid) && (
                            <ul role="group">
                              {members.map((m) => {
                                const st = machineStatus(m);
                                const isSel = selected?.id === m.id;
                                const Icon = m.type === 'VM' ? Monitor : Box;
                                return (
                                  <li key={m.id}>
                                    <button
                                      type="button"
                                      data-machine={m.id}
                                      aria-pressed={isSel}
                                      onClick={() => selectMachine(isSel ? null : m, 'infra')}
                                      className={`${rowBase} ${isSel ? 'bg-accent/20 text-white' : 'hover:bg-panel-3/60'} ${st === 'absent' ? 'text-muted' : ''}`}
                                      style={{ paddingLeft: '4.4rem' }}
                                    >
                                      <span className="relative"><Icon aria-hidden className="size-4 text-fg/75" /><StatusDot s={st} /></span>
                                      <span className="font-mono text-[12px] text-accent-soft">{m.vmid}</span>
                                      <span>({m.name})</span>
                                      {m.protection && <Lock aria-label="protected" className="size-3 text-accent-soft" />}
                                      <span className="ml-2 flex gap-1">
                                        {m.tags.map((t) => (
                                          <span key={t} className="rounded-[2px] bg-panel-3 px-1.5 font-label text-[11px] text-fg/85">{t}</span>
                                        ))}
                                      </span>
                                      <span className={st === 'absent' || st === 'creating' ? 'text-[11.5px] italic text-muted' : 'sr-only'}>{st === 'absent' ? 'not created' : st === 'creating' ? 'creating…' : st}</span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            </ul>
          )}
        </li>
      </ul>
    </div>
  );
}
