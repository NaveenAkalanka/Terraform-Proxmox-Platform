import { ShieldCheck } from 'lucide-react';
import { infra, machinesFor, repoFiles } from '../model/infra';
import { useAppState } from '../state/AppState';

/** Desktop footer: what this is, and what the view was built from. */
export function StatusBar() {
  const { env, selected } = useAppState();
  const n = machinesFor(env).length;
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-line bg-panel px-3 text-[12px] text-muted">
      <span className="inline-flex items-center gap-1.5">
        <ShieldCheck aria-hidden className="size-3.5 text-accent" />
        Sanitized showcase · not connected to real infrastructure
      </span>
      <span className="ml-auto font-mono text-[11.5px]">
        {selected ? `${selected.source.address} · ${selected.source.file.split('/').slice(-3).join('/')}:${selected.source.startLine}` : `${infra.node} · ${n} guests`}
      </span>
      <span className="font-mono text-[11.5px]">parsed from {repoFiles.filter((f) => f.lang === 'hcl').length} .tf files</span>
    </footer>
  );
}
