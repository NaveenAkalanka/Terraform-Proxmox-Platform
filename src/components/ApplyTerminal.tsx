import { CheckCircle2, Loader2, TerminalSquare, X } from 'lucide-react';
import { useApply } from '../state/ApplyState';
import { LogView } from './LogView';

/** Docked terminal that streams the simulated `terraform apply`. Hidden when no run exists. */
export function ApplyTerminal({ className = '' }: { className?: string }) {
  const { run, running, closeTerminal } = useApply();
  if (!run) return null;
  const complete = run.lines.some((l) => l.text.startsWith('Apply complete!')) && run.done && !run.lines.some((l) => l.text.startsWith('Interrupted'));
  return (
    <section aria-label="Terraform apply terminal" className={`flex min-h-0 flex-col border-t border-line bg-[#0c0d0e] ${className}`}>
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
        <TerminalSquare aria-hidden className="size-4 text-accent" />
        <h2 className="min-w-0 truncate font-label text-[13.5px] font-semibold">{run.label}</h2>
        <span role="status" className="ml-1 inline-flex shrink-0 items-center gap-1 text-[12px]">
          {running ? (
            <><Loader2 aria-hidden className="size-3.5 animate-spin text-accent-soft" /><span className="text-accent-soft">applying</span></>
          ) : complete ? (
            <><CheckCircle2 aria-hidden className="size-3.5 text-ok" /><span className="text-ok">Apply complete! {run.added} added</span></>
          ) : (
            <span className="text-warn">stopped</span>
          )}
        </span>
        <span className="ml-auto shrink-0 text-[11.5px] text-muted max-sm:hidden">simulated</span>
        {!running && (
          <button type="button" onClick={closeTerminal} aria-label="Close terminal" className="grid size-7 shrink-0 place-items-center rounded text-muted hover:bg-panel-3 hover:text-fg">
            <X aria-hidden className="size-4" />
          </button>
        )}
      </header>
      <LogView lines={run.lines} follow label={`${run.label} output`} className="flex-1" />
    </section>
  );
}
