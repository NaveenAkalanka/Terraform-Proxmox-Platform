import { useRef, type KeyboardEvent } from 'react';
import { useAppState, type EnvFilter } from '../state/AppState';
import { machinesFor } from '../model/infra';

const OPTIONS: EnvFilter[] = ['dev', 'staging', 'prod', 'mgmt', 'all'];

/** Segmented radio group. Arrow keys move between options (roving tabindex). */
export function EnvToggle({ className = '' }: { className?: string }) {
  const { env, setEnv } = useAppState();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent, i: number) => {
    const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const jump = e.key === 'Home' ? 0 : e.key === 'End' ? OPTIONS.length - 1 : null;
    if (!delta && jump === null) return;
    e.preventDefault();
    const next = jump ?? (i + delta + OPTIONS.length) % OPTIONS.length;
    setEnv(OPTIONS[next]);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-label="Environment" className={`flex rounded-md border border-line bg-panel-2 p-0.5 ${className}`}>
      {OPTIONS.map((o, i) => {
        const checked = env === o;
        return (
          <button
            key={o}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => setEnv(o)}
            onKeyDown={(e) => onKey(e, i)}
            title={`${machinesFor(o).length} machines`}
            className={`flex-1 rounded px-2.5 py-1 text-[12.5px] font-medium capitalize transition-colors ${
              checked ? 'bg-accent text-[#1a1a1a]' : 'text-fg/75 hover:bg-panel-3 hover:text-fg'
            }`}
          >
            {o}
          </button>
        );
      })}
    </div>
  );
}
