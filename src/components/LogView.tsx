import { useEffect, useLayoutEffect, useRef } from 'react';
import type { LogLine, Tone } from '../sim/terraformLog';

const TONE: Record<Tone, string> = {
  plain: 'text-[#cfd4d8]',
  cmd: 'text-[#7fd6c7] font-semibold',
  add: 'text-[#7ee2a0]',
  ok: 'text-ok font-semibold',
  head: 'text-[#f0f2f4] font-semibold',
  muted: 'text-[#8f989f]',
  warn: 'text-warn',
  err: 'text-err',
  import: 'text-info',
};

interface Props {
  lines: LogLine[];
  /** Keep the newest line in view while streaming (unless the reader scrolled up) */
  follow?: boolean;
  label: string;
  className?: string;
}

/** Terminal-style log: numbered lines, toned like a CI job log. Not announced line by line. */
export function LogView({ lines, follow = false, label, className = '' }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  useEffect(() => { pinned.current = true; }, [label]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (follow && pinned.current) el.scrollTop = el.scrollHeight;
    if (!follow) el.scrollTop = 0;
  }, [lines.length, follow, label]);

  return (
    <div
      ref={box}
      role="log"
      aria-live="off"
      aria-label={label}
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      className={`min-h-0 overflow-auto bg-[#0c0d0e] py-2 font-mono text-[12px] leading-[1.55] ${className}`}
    >
      <pre className="min-w-max">
        {lines.map((l, i) => (
          <div key={i} className="flex pr-4">
            <span aria-hidden className="w-11 shrink-0 select-none pr-3 text-right text-[#5d666d]">{i + 1}</span>
            <span className={`whitespace-pre ${TONE[l.tone ?? 'plain']}`}>{l.text || ' '}</span>
          </div>
        ))}
      </pre>
    </div>
  );
}
