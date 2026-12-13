import { useRef, type KeyboardEvent } from 'react';
import { GitBranch, Server } from 'lucide-react';
import { useAppState, type PreviewTab } from '../state/AppState';
import { InfraPane, InfraViewSwitch } from './infra/InfraPane';
import { PipelineView } from './PipelineView';

const TABS: { id: PreviewTab; label: string; Icon: typeof Server }[] = [
  { id: 'infra', label: 'Infrastructure', Icon: Server },
  { id: 'pipeline', label: 'Pipeline', Icon: GitBranch },
];

/** Desktop right-hand pane: Infrastructure / Pipeline tabs. */
export function PreviewPane() {
  const { previewTab, setPreviewTab } = useAppState();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    setPreviewTab(TABS[next].id);
    refs.current[next]?.focus();
  };

  return (
    <section aria-label="Infrastructure preview" className="flex h-full min-h-0 min-w-0 flex-col bg-panel">
      <div className="flex h-9 shrink-0 items-end justify-between gap-2 border-b border-line px-2">
        <div role="tablist" aria-label="Preview" className="flex items-end gap-1">
          {TABS.map(({ id, label, Icon }, i) => {
            const active = previewTab === id;
            return (
              <button
                key={id}
                ref={(el) => { refs.current[i] = el; }}
                id={`preview-tab-${id}`}
                role="tab"
                type="button"
                aria-selected={active}
                aria-controls={`preview-panel-${id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setPreviewTab(id)}
                onKeyDown={(e) => onKey(e, i)}
                className={`relative -mb-px flex items-center gap-1.5 rounded-t-[4px] border px-3 py-1.5 text-[13px] font-medium ${
                  active ? 'border-line border-b-[#0b0c0d] bg-[#0b0c0d] text-fg' : 'border-transparent text-muted hover:text-fg'
                }`}
              >
                <Icon aria-hidden className={`size-3.5 ${active ? 'text-accent' : ''}`} />
                {label}
              </button>
            );
          })}
        </div>
        {previewTab === 'infra' && <div className="self-center"><InfraViewSwitch /></div>}
      </div>
      <div
        id={`preview-panel-${previewTab}`}
        role="tabpanel"
        aria-labelledby={`preview-tab-${previewTab}`}
        className="min-h-0 flex-1"
      >
        {previewTab === 'infra' ? <InfraPane /> : <PipelineView />}
      </div>
    </section>
  );
}
