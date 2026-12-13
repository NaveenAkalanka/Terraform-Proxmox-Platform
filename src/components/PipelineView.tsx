import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CheckCircle2, CircleDashed, FileCode2, GitBranch, GitCommitHorizontal, Loader2, Play, Settings2 } from 'lucide-react';
import { BRANCHES, type Branch, type CiJob } from '../model/types';
import { branchFor, ci, fakeSha, jobLog, pipelineFor, stackOf, type JobStatus } from '../ci/pipeline';
import { useAppState } from '../state/AppState';
import { useApply } from '../state/ApplyState';
import { LogView } from './LogView';

const STATUS_LABEL: Record<JobStatus, string> = { passed: 'passed', manual: 'manual', running: 'running', pending: 'pending' };

function StatusIcon({ s, className = 'size-4' }: { s: JobStatus; className?: string }) {
  if (s === 'passed') return <CheckCircle2 aria-hidden className={`${className} text-ok`} />;
  if (s === 'running') return <Loader2 aria-hidden className={`${className} animate-spin text-accent-soft`} />;
  if (s === 'manual') return <Settings2 aria-hidden className={`${className} text-muted`} />;
  return <CircleDashed aria-hidden className={`${className} text-muted`} />;
}

function BranchSwitch({ value, onChange }: { value: Branch; onChange: (b: Branch) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + BRANCHES.length) % BRANCHES.length;
    onChange(BRANCHES[n]);
    refs.current[n]?.focus();
  };
  return (
    <div role="radiogroup" aria-label="Branch pipeline" className="flex rounded border border-line bg-panel p-0.5">
      {BRANCHES.map((b, i) => (
        <button
          key={b}
          ref={(el) => { refs.current[i] = el; }}
          type="button"
          role="radio"
          aria-checked={value === b}
          aria-label={`branch ${b}`}
          tabIndex={value === b ? 0 : -1}
          onClick={() => onChange(b)}
          onKeyDown={(e) => onKey(e, i)}
          className={`inline-flex items-center gap-1 rounded-[3px] px-2 py-[3px] font-mono text-[12px] ${value === b ? 'bg-panel-3 text-fg' : 'text-muted hover:text-fg'}`}
        >
          <GitBranch aria-hidden className="size-3" />{b}
        </button>
      ))}
    </div>
  );
}

/** GitLab-style pipeline graph for one branch, built from the real .gitlab-ci.yml. */
export function PipelineView() {
  const { env, openFile, setMobileTab } = useAppState();
  const { resourceState, run, running, runApply } = useApply();
  const [branch, setBranch] = useState<Branch>(branchFor(env));
  useEffect(() => setBranch(branchFor(env)), [env]);

  const columns = useMemo(() => pipelineFor(branch), [branch]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const allJobs = columns.flatMap((c) => c.jobs);
  const selected = allJobs.find((j) => j.name === selectedName) ?? allJobs.find((j) => j.stage === 'plan') ?? allJobs[0];

  const present = (a: string) => resourceState(a) === 'present';
  const statusOf = (j: CiJob): JobStatus => {
    if (j.stage !== 'apply') return 'passed';
    const s = stackOf(j);
    if (!s) return 'manual';
    if (running && run?.stackIds.includes(s.id) && !run.finished.includes(s.id)) return 'running';
    return s.resources.every((r) => present(r.address)) ? 'passed' : 'manual';
  };
  const selStatus = selected ? statusOf(selected) : 'pending';
  const log = useMemo(
    () => (selected ? (selStatus === 'running' && run ? run.lines : jobLog(selected, branch, selStatus, present)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected?.name, branch, selStatus, resourceState, run?.lines],
  );

  const passed = allJobs.filter((j) => statusOf(j) === 'passed').length;
  const manual = allJobs.filter((j) => statusOf(j) === 'manual').length;

  const play = (j: CiJob) => {
    const s = stackOf(j);
    if (!s || running) return;
    setSelectedName(j.name);
    runApply([s.id], `${j.name} · terraform apply`);
  };

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-panel-2">
      <div className="shrink-0 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="font-label text-[16px] font-semibold">Pipeline</h2>
          <span className="inline-flex items-center gap-1 font-mono text-[12px] text-muted">
            <GitCommitHorizontal aria-hidden className="size-3.5" />{fakeSha(branch)}
          </span>
          <span className="text-[12px] text-muted">push to <span className="font-mono text-fg">{branch}</span> · {passed} passed{manual ? ` · ${manual} manual` : ''}</span>
          <div className="ml-auto"><BranchSwitch value={branch} onChange={(b) => { setBranch(b); setSelectedName(null); }} /></div>
        </div>
        <p className="mt-1.5 text-[12px] text-muted">
          Stages and jobs come from <button type="button" onClick={() => { openFile(ci.file); setMobileTab('code'); }} className="font-mono text-info underline decoration-info/40 underline-offset-2 hover:decoration-info">.gitlab-ci.yml</button> and its rules for this branch. Runs are simulated.
        </p>
      </div>

      <div className="max-h-[42%] shrink-0 overflow-y-auto border-b border-line px-4 py-3 @[700px]:max-h-none">
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(158px,1fr))] gap-x-4 gap-y-3" aria-label={`Stages of the ${branch} pipeline`}>
          {columns.map((col) => (
            <li key={col.stage}>
              <h3 className="mb-2 font-label text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">{col.stage}</h3>
              <ul className="space-y-1.5">
                {col.jobs.map((j) => {
                  const s = statusOf(j);
                  const isSel = selected?.name === j.name;
                  return (
                    <li key={j.name} className="relative">
                      <button
                        type="button"
                        onClick={() => setSelectedName(j.name)}
                        aria-pressed={isSel}
                        aria-label={`${j.name}, ${STATUS_LABEL[s]}`}
                        className={`flex w-full items-center gap-2 rounded-full border py-1 pl-1.5 pr-8 text-left text-[12.5px] ${
                          isSel ? 'border-accent bg-accent/[0.12] text-white' : 'border-line bg-panel hover:border-muted'
                        }`}
                      >
                        <StatusIcon s={s} />
                        <span className="truncate font-mono text-[12px]">{j.name}</span>
                      </button>
                      {s === 'manual' && (
                        <button
                          type="button"
                          onClick={() => play(j)}
                          disabled={running}
                          aria-label={`Run ${j.name}`}
                          title={`Run ${j.name}`}
                          className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-full border border-line bg-panel-3 text-fg hover:border-accent hover:text-accent-soft disabled:opacity-40"
                        >
                          <Play aria-hidden className="size-3 fill-current" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      </div>

      {selected && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
            <StatusIcon s={selStatus} className="size-3.5" />
            <span className="truncate font-mono text-[12.5px] text-fg">{selected.name}</span>
            <span className="text-[12px] text-muted">{selected.stage} · {STATUS_LABEL[selStatus]}</span>
            <button
              type="button"
              onClick={() => { openFile(ci.file, { start: selected.line, end: selected.line + 2 }); setMobileTab('code'); }}
              className="ml-auto inline-flex shrink-0 items-center gap-1 text-[12px] text-info hover:underline"
            >
              <FileCode2 aria-hidden className="size-3.5" /> line {selected.line}
            </button>
          </div>
          <LogView lines={log} follow={selStatus === 'running'} label={`Log of ${selected.name}`} className="flex-1" />
        </div>
      )}
    </div>
  );
}
