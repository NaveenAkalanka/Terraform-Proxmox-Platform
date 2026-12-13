/**
 * Apply playback: which planned resources exist, and the run that is streaming.
 * Starts "deployed" (everything the code declares exists). Reset empties the chosen
 * environment; Run apply replays `terraform apply` for it from empty.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { infra } from '../model/infra';
import type { Env, Machine, Stack } from '../model/types';
import { applyTimeline, type LogLine } from '../sim/terraformLog';
import { usePrefersReducedMotion } from '../hooks/useMedia';

export type ResourceState = 'absent' | 'creating' | 'present';
export type MachineStatus = 'absent' | 'creating' | 'running' | 'stopped';

export interface ApplyRun {
  id: number;
  label: string;
  stackIds: string[];
  lines: LogLine[];
  done: boolean;
  /** Stacks whose apply has finished in this run */
  finished: string[];
  added: number;
}

interface ApplyState {
  resourceState: (address: string) => ResourceState;
  machineStatus: (m: Machine) => MachineStatus;
  run: ApplyRun | null;
  running: boolean;
  /** Replay `terraform apply` for these stacks, from empty */
  runApply: (stackIds: string[], label: string) => void;
  /** Return these stacks to the empty state (stops a running apply) */
  reset: (stackIds: string[]) => void;
  closeTerminal: () => void;
}

const Ctx = createContext<ApplyState | null>(null);

/** Machine id -> address of its main resource (the container or VM). */
const MACHINE_ADDRESS = new Map(infra.stacks.flatMap((s) => s.resources.filter((r) => r.machineId).map((r) => [r.machineId!, r.address] as const)));

export const stacksForEnv = (env: Env | 'all'): Stack[] => infra.stacks.filter((s) => env === 'all' || s.env === env);

export function ApplyStateProvider({ children }: { children: ReactNode }) {
  const reduced = usePrefersReducedMotion();
  const [states, setStates] = useState<Map<string, ResourceState>>(new Map()); // missing key = present
  const [run, setRun] = useState<ApplyRun | null>(null);
  const timers = useRef<number[]>([]);
  const runId = useRef(0);

  const stop = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };
  useEffect(() => stop, []);

  const resourceState = useCallback((a: string) => states.get(a) ?? 'present', [states]);

  const machineStatus = useCallback((m: Machine): MachineStatus => {
    const a = MACHINE_ADDRESS.get(m.id);
    const s = a ? states.get(a) ?? 'present' : 'present';
    if (s === 'present') return m.started.value ? 'running' : 'stopped';
    return s;
  }, [states]);

  const addressesOf = (stackIds: string[]) => infra.stacks.filter((s) => stackIds.includes(s.id)).flatMap((s) => s.resources.map((r) => r.address));

  const reset = useCallback((stackIds: string[]) => {
    stop();
    setRun((r) => (r && !r.done ? { ...r, done: true, lines: [...r.lines, { text: '', tone: 'plain' }, { text: 'Interrupted: environment reset to the empty state.', tone: 'warn' }] } : r));
    setStates((prev) => {
      const next = new Map(prev);
      for (const a of addressesOf(stackIds)) next.set(a, 'absent');
      return next;
    });
  }, []);

  const runApply = useCallback((stackIds: string[], label: string) => {
    stop();
    const stacks = infra.stacks.filter((s) => stackIds.includes(s.id));
    const addresses = addressesOf(stackIds);
    const id = ++runId.current;
    // Start from empty for these stacks.
    const empty = new Map(states);
    for (const a of addresses) empty.set(a, 'absent');
    const { events } = applyTimeline(stacks, (a) => (empty.get(a) ?? 'present') === 'present');
    const header: LogLine[] = [
      { text: `# Simulated run: ${label}. Not connected to real infrastructure.`, tone: 'muted' },
      { text: '' },
    ];
    const added = events.filter((e) => e.state === 'created').length;

    if (reduced) {
      // No streaming: land on the final state with the whole log.
      const done = new Map(states);
      for (const a of addresses) done.delete(a);
      setStates(done);
      setRun({ id, label, stackIds, lines: [...header, ...events.flatMap((e) => (e.line ? [e.line] : []))], done: true, finished: stackIds, added });
      return;
    }

    setStates(empty);
    setRun({ id, label, stackIds, lines: header, done: false, finished: [], added });

    // Batch events into ~16ms frames so long runs stay smooth.
    const buckets = new Map<number, typeof events>();
    for (const e of events) {
      const k = Math.round(e.at / 16) * 16;
      buckets.set(k, [...(buckets.get(k) ?? []), e]);
    }
    const lastAt = Math.max(0, ...buckets.keys());
    for (const [at, batch] of buckets) {
      timers.current.push(window.setTimeout(() => {
        if (runId.current !== id) return;
        setStates((prev) => {
          let next: Map<string, ResourceState> | null = null;
          for (const e of batch) if (e.address && e.state) {
            next ??= new Map(prev);
            if (e.state === 'created') next.delete(e.address); else next.set(e.address, 'creating');
          }
          return next ?? prev;
        });
        setRun((r) => {
          if (!r || r.id !== id) return r;
          const lines = batch.flatMap((e) => (e.line ? [e.line] : []));
          const finished = [...r.finished];
          for (const e of batch) if (e.line?.text.startsWith('Apply complete!')) {
            const s = stacks.find((x) => !finished.includes(x.id));
            if (s) finished.push(s.id);
          }
          return { ...r, lines: [...r.lines, ...lines], finished, done: at === lastAt };
        });
      }, at));
    }
    if (!events.length) setRun((r) => (r ? { ...r, done: true } : r));
  }, [states, reduced]);

  const closeTerminal = useCallback(() => setRun((r) => (r && r.done ? null : r)), []);

  const value = useMemo<ApplyState>(() => ({
    resourceState, machineStatus, run, running: !!run && !run.done, runApply, reset, closeTerminal,
  }), [resourceState, machineStatus, run, runApply, reset, closeTerminal]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApply(): ApplyState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApply outside ApplyStateProvider');
  return v;
}
