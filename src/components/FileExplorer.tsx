import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FileCode2, FileText, Folder, FolderOpen, Workflow } from 'lucide-react';
import { filesFor } from '../model/infra';
import { ancestors, buildTree, type TreeNode } from '../lib/fileTree';
import { useAppState } from '../state/AppState';

function FileIcon({ name }: { name: string }) {
  if (name.endsWith('.tf')) return <FileCode2 aria-hidden className="size-4 shrink-0 text-[#a58bf5]" />;
  if (name.endsWith('.md')) return <FileText aria-hidden className="size-4 shrink-0 text-info" />;
  return <Workflow aria-hidden className="size-4 shrink-0 text-accent-soft" />;
}

interface Props {
  /** Called after a file is opened (the mobile drawer closes itself) */
  onOpen?: () => void;
  /** The drawer has its own title bar */
  hideHeader?: boolean;
}

export function FileExplorer({ onOpen, hideHeader }: Props) {
  const { env, openPath, openFile, selectMachine } = useAppState();
  const tree = useMemo(() => buildTree(filesFor(env)), [env]);

  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['pve-01', 'pve-01/environments', ...ancestors(openPath)]),
  );

  // Keep the open file's folders expanded, and open the chosen environment's folder.
  useEffect(() => {
    setExpanded((prev) => {
      const next = new Set(prev);
      ancestors(openPath).forEach((p) => next.add(p));
      if (env !== 'all') next.add(`pve-01/environments/${env}`);
      return next;
    });
  }, [openPath, env]);

  const toggle = (path: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const render = (nodes: TreeNode[], depth: number) => (
    <ul role={depth === 0 ? undefined : 'group'} className="min-w-max">
      {nodes.map((n) => {
        const pad = { paddingLeft: `${0.5 + depth * 0.85}rem` };
        if (n.kind === 'dir') {
          const open = expanded.has(n.path);
          return (
            <li key={n.path}>
              <button
                type="button"
                onClick={() => toggle(n.path)}
                aria-expanded={open}
                className="flex w-full items-center gap-1.5 py-[3px] pr-3 text-left text-[13px] text-fg/90 hover:bg-panel-3/60"
                style={pad}
              >
                <ChevronRight aria-hidden className={`size-3.5 shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`} />
                {open
                  ? <FolderOpen aria-hidden className="size-4 shrink-0 text-accent/80" />
                  : <Folder aria-hidden className="size-4 shrink-0 text-accent/80" />}
                <span>{n.name}</span>
              </button>
              {open && render(n.children, depth + 1)}
            </li>
          );
        }
        const active = n.path === openPath;
        return (
          <li key={n.path}>
            <button
              type="button"
              onClick={() => {
                openFile(n.path);
                selectMachine(null);
                onOpen?.();
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center gap-1.5 py-[3px] pr-3 text-left text-[13px] ${
                active ? 'bg-accent/[0.16] font-medium text-white' : 'text-fg/80 hover:bg-panel-3/60'
              }`}
              style={{ paddingLeft: `${1.4 + depth * 0.85}rem` }}
            >
              <FileIcon name={n.name} />
              <span>{n.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <nav aria-label="Repository files" className="flex h-full min-h-0 flex-col bg-panel">
      <div className={`h-9 shrink-0 items-center justify-between border-b border-line px-3 ${hideHeader ? 'hidden' : 'flex'}`}>
        <h2 className="font-label text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">Explorer</h2>
        <span className="text-[11px] text-muted">{env === 'all' ? 'all envs' : env}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-1">{render(tree, 0)}</div>
    </nav>
  );
}
