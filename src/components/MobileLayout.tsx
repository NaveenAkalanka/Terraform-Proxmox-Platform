import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Code2, FolderTree, GitBranch, Rows3, Server, X } from 'lucide-react';
import { useAppState, type MobileTab } from '../state/AppState';
import { FileExplorer } from './FileExplorer';
import { CodeViewer } from './CodeViewer';
import { PipelineView } from './PipelineView';
import { InfraPane } from './infra/InfraPane';

const TABS: { id: MobileTab; label: string; Icon: typeof Code2 }[] = [
  { id: 'code', label: 'Code', Icon: Code2 },
  { id: 'infra', label: 'Infra', Icon: Server },
  { id: 'pipeline', label: 'Pipeline', Icon: GitBranch },
];

function ExplorerDrawer() {
  const { drawerOpen, setDrawerOpen, env } = useAppState();
  const panel = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (drawerOpen) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      panel.current?.querySelector<HTMLElement>('button')?.focus();
    } else {
      returnFocus.current?.focus?.();
    }
  }, [drawerOpen]);

  // Escape closes; Tab stays inside the drawer while it is open.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { setDrawerOpen(false); return; }
    if (e.key !== 'Tab' || !panel.current) return;
    const items = panel.current.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]');
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <div className={`fixed inset-0 z-40 ${drawerOpen ? '' : 'pointer-events-none'}`} aria-hidden={!drawerOpen}>
      <div
        className={`absolute inset-0 bg-black/60 transition-opacity duration-200 ${drawerOpen ? 'opacity-100' : 'opacity-0'}`}
        onClick={() => setDrawerOpen(false)}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Repository files"
        inert={!drawerOpen}
        onKeyDown={onKey}
        className={`absolute inset-y-0 left-0 flex w-[85vw] max-w-80 flex-col border-r border-line bg-panel shadow-2xl transition-transform duration-200 ease-out ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-line pl-3 pr-1">
          <span className="text-[13px] font-semibold">Files <span className="font-normal text-muted">· {env === 'all' ? 'all envs' : env}</span></span>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="grid size-9 place-items-center rounded text-muted hover:bg-panel-3 hover:text-fg"
            aria-label="Close files"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <FileExplorer hideHeader onOpen={() => setDrawerOpen(false)} />
        </div>
      </div>
    </div>
  );
}

/** < 1024px: one view at a time (Code / Infra / Pipeline), files in a slide-out drawer. */
export function MobileLayout() {
  const { mobileTab, setMobileTab, setDrawerOpen, selected } = useAppState();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    setMobileTab(TABS[next].id);
    refs.current[next]?.focus();
  };

  const filesButton = (
    <button
      type="button"
      onClick={() => setDrawerOpen(true)}
      className="inline-flex shrink-0 items-center gap-1.5 rounded border border-line px-2 py-1 text-[12.5px] text-fg/85 hover:border-muted"
    >
      <FolderTree aria-hidden className="size-3.5 text-accent" />
      Files
    </button>
  );

  // When a machine is selected from the code, offer a way back to it in the rack.
  const rackLink = selected && (
    <button
      type="button"
      onClick={() => setMobileTab('infra')}
      className="inline-flex max-w-[45%] shrink-0 items-center gap-1 rounded border border-accent/50 px-2 py-1 text-[12px] text-accent-soft"
    >
      <Rows3 aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{selected.name}</span>
    </button>
  );

  return (
    <>
      <main
        id={`mobile-panel-${mobileTab}`}
        role="tabpanel"
        aria-labelledby={`mobile-tab-${mobileTab}`}
        className="min-h-0 flex-1 overflow-hidden"
      >
        {mobileTab === 'code' && <CodeViewer leading={filesButton} trailing={rackLink} />}
        {mobileTab === 'infra' && <InfraPane mobile onViewCode={() => setMobileTab('code')} />}
        {mobileTab === 'pipeline' && <PipelineView />}
      </main>

      <nav className="shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]">
        <div role="tablist" aria-label="View" className="grid grid-cols-3">
          {TABS.map(({ id, label, Icon }, i) => {
            const active = mobileTab === id;
            return (
              <button
                key={id}
                ref={(el) => { refs.current[i] = el; }}
                id={`mobile-tab-${id}`}
                role="tab"
                type="button"
                aria-selected={active}
                aria-controls={`mobile-panel-${id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setMobileTab(id)}
                onKeyDown={(e) => onKey(e, i)}
                className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[11.5px] font-medium ${
                  active ? 'text-accent shadow-[inset_0_2px_0_var(--color-accent)]' : 'text-muted'
                }`}
              >
                <Icon aria-hidden className="size-5" />
                {label}
              </button>
            );
          })}
        </div>
      </nav>

      <ExplorerDrawer />
    </>
  );
}
