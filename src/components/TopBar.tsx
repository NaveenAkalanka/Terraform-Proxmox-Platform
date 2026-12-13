import { ExternalLink, Loader2, Play, RotateCcw } from 'lucide-react';
import { useAppState } from '../state/AppState';
import { stacksForEnv, useApply } from '../state/ApplyState';
import { EnvToggle } from './EnvToggle';
import { REPO_URL } from '../config';

function Mark() {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className="size-7 shrink-0">
      <rect width="32" height="32" rx="7" fill="#25292d" />
      <path d="M8 9h7v4H8zm9 0h7v4h-7zM8 15h7v4H8zm9 0h7v4h-7zM8 21h16v2H8z" fill="#e57000" />
    </svg>
  );
}

export function TopBar({ compact }: { compact: boolean }) {
  const { env, setPreviewTab, setMobileTab, selectMachine } = useAppState();
  const { runApply, reset, running, resourceState } = useApply();
  const stacks = stacksForEnv(env);
  const scope = env === 'all' ? 'all environments' : env;
  const anyPresent = stacks.some((s) => s.resources.some((r) => resourceState(r.address) !== 'absent'));

  const apply = (
    <button
      type="button"
      disabled={running}
      onClick={() => {
        selectMachine(null);
        setPreviewTab('infra');
        setMobileTab('infra');
        runApply(stacks.map((s) => s.id), `terraform apply · ${scope}`);
      }}
      title={`Replay terraform apply for ${scope} (${stacks.length} stacks), from empty`}
      className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[13px] font-semibold text-[#1a1106] shadow-[0_1px_0_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.2)] enabled:hover:bg-accent-soft disabled:cursor-progress disabled:opacity-70"
    >
      {running ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Play aria-hidden className="size-3.5 fill-current" />}
      {running ? (compact ? 'Applying' : 'Applying…') : compact ? 'Apply' : 'Run apply'}
    </button>
  );
  const resetBtn = (
    <button
      type="button"
      onClick={() => { selectMachine(null); reset(stacks.map((s) => s.id)); }}
      disabled={!anyPresent && !running}
      title={`Empty ${scope}: back to before the first apply`}
      aria-label={compact ? `Reset ${scope} to empty` : undefined}
      className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-[13px] text-fg/85 enabled:hover:border-muted enabled:hover:text-fg disabled:opacity-40"
    >
      <RotateCcw aria-hidden className="size-3.5" />
      {!compact && 'Reset'}
    </button>
  );
  const repo = (
    <a
      href={REPO_URL}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-[13px] text-fg/85 hover:border-muted hover:text-fg"
    >
      <ExternalLink aria-hidden className="size-3.5" />
      <span className={compact ? 'sr-only' : ''}>Repository</span>
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );

  const title = (
    <div className="flex min-w-0 items-center gap-2.5">
      {!compact && <Mark />}
      <div className="min-w-0 leading-tight">
        <h1 className="truncate font-label text-[17px] font-semibold tracking-[0.01em] text-fg">
          pve-01 <span className="text-accent">Live Preview</span>
        </h1>
        <p className="truncate text-[12px] text-muted">Terraform code → the Proxmox homelab it builds</p>
      </div>
    </div>
  );

  if (compact) {
    return (
      <header className="shrink-0 border-b border-line bg-panel px-3 pt-2 pb-2">
        <div className="flex items-center justify-between gap-2">
          {title}
          <div className="flex shrink-0 items-center gap-1.5">{apply}{resetBtn}{repo}</div>
        </div>
        <EnvToggle className="mt-2 w-full" />
      </header>
    );
  }

  return (
    <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line bg-panel px-4">
      <div className="flex-1">{title}</div>
      <EnvToggle />
      <div className="flex flex-1 items-center justify-end gap-2">{apply}{resetBtn}{repo}</div>
    </header>
  );
}
