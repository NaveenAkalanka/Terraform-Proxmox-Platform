import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';

interface Props {
  /** Share of the container given to the left pane, 0..1 */
  ratio: number;
  onChange: (ratio: number) => void;
  container: RefObject<HTMLElement | null>;
  min?: number;
  max?: number;
  label: string;
}

/** Vertical splitter: drag with mouse/touch, or focus and use arrow keys / Home / End. */
export function SplitDivider({ ratio, onChange, container, min = 0.25, max = 0.75, label }: Props) {
  const dragging = useRef(false);
  const clamp = (r: number) => Math.min(max, Math.max(min, r));

  const move = (e: PointerEvent) => {
    if (!dragging.current || !container.current) return;
    const rect = container.current.getBoundingClientRect();
    onChange(clamp((e.clientX - rect.left) / rect.width));
  };

  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const next =
      e.key === 'ArrowLeft' ? ratio - step
      : e.key === 'ArrowRight' ? ratio + step
      : e.key === 'Home' ? min
      : e.key === 'End' ? max
      : null;
    if (next === null) return;
    e.preventDefault();
    onChange(clamp(next));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={Math.round(min * 100)}
      aria-valuemax={Math.round(max * 100)}
      aria-valuenow={Math.round(ratio * 100)}
      tabIndex={0}
      onKeyDown={onKey}
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={(e) => {
        dragging.current = false;
        e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onDoubleClick={() => onChange(0.5)}
      className="group relative z-10 w-1.5 shrink-0 cursor-col-resize touch-none bg-line/60 hover:bg-accent/70 focus-visible:bg-accent"
    >
      <span aria-hidden className="absolute inset-y-0 -left-1.5 -right-1.5" />
      <span aria-hidden className="absolute top-1/2 left-1/2 h-8 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded bg-muted/60 group-hover:bg-fg" />
    </div>
  );
}
