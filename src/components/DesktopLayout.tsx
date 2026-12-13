import { useRef, useState } from 'react';
import { FileExplorer } from './FileExplorer';
import { CodeViewer } from './CodeViewer';
import { PreviewPane } from './PreviewPane';
import { SplitDivider } from './SplitDivider';
import { ApplyTerminal } from './ApplyTerminal';

/** >= 1024px: explorer | code | preview, with a draggable divider between code and preview. */
export function DesktopLayout() {
  const split = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(0.52);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="w-60 shrink-0 border-r border-line xl:w-64">
        <FileExplorer />
      </div>
      <div ref={split} className="flex min-h-0 min-w-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-col" style={{ flexBasis: `${ratio * 100}%`, flexGrow: 0, flexShrink: 0 }}>
          <div className="min-h-0 flex-1"><CodeViewer /></div>
          <ApplyTerminal className="h-[42%]" />
        </div>
        <SplitDivider ratio={ratio} onChange={setRatio} container={split} label="Resize code and preview panels" />
        <div className="min-h-0 min-w-0 flex-1">
          <PreviewPane />
        </div>
      </div>
    </div>
  );
}
