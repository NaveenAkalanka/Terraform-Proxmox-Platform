import { useRef, type KeyboardEvent } from 'react';
import { Rows3, ListTree } from 'lucide-react';
import { useAppState, type InfraView } from '../../state/AppState';
import { Rack } from './Rack';
import { ResourceTree } from './ResourceTree';
import { SummaryPanel } from './SummaryPanel';
import { ApplyTerminal } from '../ApplyTerminal';
import { useApply } from '../../state/ApplyState';

const VIEWS: { id: InfraView; label: string; Icon: typeof Rows3 }[] = [
  { id: 'rack', label: 'Rack', Icon: Rows3 },
  { id: 'tree', label: 'Tree', Icon: ListTree },
];

/** Rack / Tree switch, as a radio group (arrow keys move). */
export function InfraViewSwitch() {
  const { infraView, setInfraView } = useAppState();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const next = (i + 1) % VIEWS.length;
    setInfraView(VIEWS[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label="Infrastructure view" className="flex rounded border border-line bg-panel p-0.5">
      {VIEWS.map(({ id, label, Icon }, i) => {
        const on = infraView === id;
        return (
          <button
            key={id}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => setInfraView(id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`inline-flex items-center gap-1 rounded-[3px] px-2 py-[3px] text-[12px] font-medium ${on ? 'bg-panel-3 text-fg' : 'text-muted hover:text-fg'}`}
          >
            <Icon aria-hidden className="size-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

interface Props {
  /** Mobile: show the view switch in its own bar, and a "View code" action in the summary */
  mobile?: boolean;
  onViewCode?: () => void;
}

export function InfraPane({ mobile = false, onViewCode }: Props) {
  const { infraView } = useAppState();
  const { run } = useApply();
  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0b0c0d]">
      {mobile && (
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-line bg-panel px-3">
          <span className="font-label text-[13px] font-semibold tracking-[0.04em]">Infrastructure</span>
          <InfraViewSwitch />
        </div>
      )}
      <div className={`min-h-0 flex-1 overflow-auto ${infraView === 'tree' ? 'bg-panel-2' : ''}`}>
        {infraView === 'rack' ? <Rack /> : <ResourceTree />}
      </div>
      {mobile && run ? <ApplyTerminal className="h-[46%] shrink-0" /> : <SummaryPanel onViewCode={onViewCode} compactEmpty={mobile} />}
    </div>
  );
}
