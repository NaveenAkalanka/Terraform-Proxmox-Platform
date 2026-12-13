import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { HighlighterCore } from 'shiki/core';
import { fileByPath, machineForLine, selectableLines } from '../model/infra';
import { loadHighlighter, tokenize } from '../lib/highlighter';
import { useAppState } from '../state/AppState';
import { usePrefersReducedMotion } from '../hooks/useMedia';
import { MarkdownView } from './MarkdownView';

const LANG_LABEL = { hcl: 'HCL', yaml: 'YAML', markdown: 'Markdown' } as const;

interface Props {
  /** Extra controls on the left of the header (e.g. the mobile "Files" button) */
  leading?: ReactNode;
  /** Extra controls on the right of the header */
  trailing?: ReactNode;
}

export function CodeViewer({ leading, trailing }: Props) {
  const { openPath, highlight, selectMachine, selectionSource } = useAppState();
  const file = fileByPath(openPath);
  const [hl, setHl] = useState<HighlighterCore | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  /** Markdown opens rendered; the choice sticks while browsing other files. */
  const [mdMode, setMdMode] = useState<'preview' | 'source'>('preview');
  const showPreview = file?.lang === 'markdown' && mdMode === 'preview';

  useEffect(() => {
    let alive = true;
    loadHighlighter().then((h) => alive && setHl(h));
    return () => { alive = false; };
  }, []);

  const lines = useMemo(() => (file ? file.content.replace(/\n$/, '').split('\n') : []), [file]);
  const clickable = useMemo(() => (file ? selectableLines(file.path, lines) : new Set<number>()), [file, lines]);
  const onLineClick = (n: number) => {
    const m = file && machineForLine(file.path, n, lines[n - 1]);
    if (m) selectMachine(m, 'code');
  };
  const tokens = useMemo(() => (hl && file ? tokenize(hl, file.path, file.content.replace(/\n$/, ''), file.lang) : null), [hl, file]);

  // New file: back to the top. Highlighted block: bring it into view.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (!highlight) { el.scrollTo({ top: 0 }); return; }
    if (selectionSource === 'code') return;
    const target = el.querySelector<HTMLElement>(`[data-line="${highlight.start}"]`);
    if (!target) return;
    const top = target.offsetTop - el.clientHeight * 0.25;
    el.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' });
  }, [openPath, highlight, reduced, mdMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const crumbs = openPath.split('/');
  const gutter = String(lines.length).length;

  return (
    <section aria-label="Code viewer" className="flex h-full min-h-0 min-w-0 flex-col bg-code">
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-panel px-2">
        {leading}
        <p className="min-w-0 flex-1 truncate text-[12.5px] text-muted" title={openPath}>
          {crumbs.map((c, i) => (
            <span key={i}>
              {i > 0 && <span aria-hidden className="px-1 text-muted/60">/</span>}
              <span className={i === crumbs.length - 1 ? 'text-fg' : ''}>{c}</span>
            </span>
          ))}
        </p>
        {trailing}
        {file?.lang === 'markdown' ? (
          <div role="group" aria-label="Markdown view" className="flex shrink-0 rounded border border-line p-px text-[11.5px]">
            {(['preview', 'source'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mdMode === m}
                onClick={() => setMdMode(m)}
                className={`rounded-[3px] px-2 py-px capitalize transition-colors ${
                  mdMode === m ? 'bg-panel-3 text-fg' : 'text-muted hover:text-fg'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        ) : (
          file && <span className="shrink-0 rounded border border-line px-1.5 py-px text-[11px] text-muted">{LANG_LABEL[file.lang]}</span>
        )}
      </header>

      {!file ? (
        <p className="p-4 text-muted">File not found.</p>
      ) : (
        <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto" tabIndex={0} aria-label={`Contents of ${openPath}`}>
          {showPreview ? (
            <MarkdownView path={file.path} content={file.content} hl={hl} />
          ) : (
          <pre className="min-w-max py-2 font-mono text-[12.5px] leading-[1.6]">
            <code>
              {lines.map((text, i) => {
                const n = i + 1;
                const inBlock = highlight && n >= highlight.start && n <= highlight.end;
                const canSelect = clickable.has(n);
                return (
                  <div
                    key={n}
                    data-line={n}
                    onClick={canSelect ? () => onLineClick(n) : undefined}
                    title={canSelect && !inBlock ? 'Click to select this machine' : undefined}
                    className={`flex pr-6 ${canSelect ? 'cursor-pointer' : ''} ${
                      inBlock ? 'bg-accent/[0.13] shadow-[inset_3px_0_0_var(--color-accent)]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`sticky left-0 shrink-0 select-none pr-4 pl-3 text-right ${
                        inBlock ? 'bg-[#2a1b0e] text-accent-soft shadow-[inset_3px_0_0_var(--color-accent)]' : 'bg-code text-[#7d8590]'
                      }`}
                      style={{ width: `${gutter + 3}ch` }}
                    >
                      {n}
                    </span>
                    <span className="whitespace-pre">
                      {tokens?.[i]
                        ? tokens[i].map((t, j) => (
                            <span key={j} style={{ color: t.color, fontStyle: t.fontStyle === 1 ? 'italic' : undefined }}>{t.content}</span>
                          ))
                        : text || ' '}
                      {tokens?.[i]?.length === 0 && ' '}
                    </span>
                  </div>
                );
              })}
            </code>
          </pre>
          )}
        </div>
      )}
    </section>
  );
}
