import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Env, Machine } from '../model/types';
import { machineById } from '../model/infra';

export type EnvFilter = Env | 'all';
export type MobileTab = 'code' | 'infra' | 'pipeline';
export type PreviewTab = 'infra' | 'pipeline';
export type InfraView = 'rack' | 'tree';
export interface LineRange { start: number; end: number }

export const DEFAULT_FILE = 'pve-01/README.md';

/** Where a selection came from: the side that was clicked does not need to scroll itself. */
export type SelectionSource = 'infra' | 'code';

interface AppState {
  env: EnvFilter;
  setEnv: (env: EnvFilter) => void;

  openPath: string;
  /** Lines to highlight in the open file (a machine's block) */
  highlight: LineRange | null;
  openFile: (path: string, highlight?: LineRange | null) => void;

  selected: Machine | null;
  selectionSource: SelectionSource | null;
  /** Select a machine; opens and highlights its block. Pass null to clear. */
  selectMachine: (machine: Machine | null, source?: SelectionSource) => void;

  infraView: InfraView;
  setInfraView: (v: InfraView) => void;
  mobileTab: MobileTab;
  setMobileTab: (tab: MobileTab) => void;
  previewTab: PreviewTab;
  setPreviewTab: (tab: PreviewTab) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [env, setEnv] = useState<EnvFilter>('all');
  const [openPath, setOpenPath] = useState(DEFAULT_FILE);
  const [highlight, setHighlight] = useState<LineRange | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectionSource, setSelectionSource] = useState<SelectionSource | null>(null);
  const [infraView, setInfraView] = useState<InfraView>('rack');
  const [mobileTab, setMobileTab] = useState<MobileTab>('code');
  const [previewTab, setPreviewTab] = useState<PreviewTab>('infra');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const openFile = useCallback((path: string, range: LineRange | null = null) => {
    setOpenPath(path);
    setHighlight(range);
  }, []);

  const selectMachine = useCallback((m: Machine | null, source: SelectionSource = 'infra') => {
    setSelectionSource(m ? source : null);
    setSelectedId(m?.id ?? null);
    if (m) {
      setOpenPath(m.source.file);
      setHighlight({ start: m.source.startLine, end: m.source.endLine });
      setPreviewTab('infra');
    }
  }, []);

  // A selection outside the chosen environment is dropped.
  useEffect(() => {
    if (env === 'all' || !selectedId) return;
    if (machineById(selectedId)?.env !== env) {
      setSelectedId(null);
      setHighlight(null);
    }
  }, [env, selectedId]);

  const selected = selectedId ? machineById(selectedId) ?? null : null;

  const value = useMemo<AppState>(
    () => ({
      env, setEnv, openPath, highlight, openFile, selected, selectionSource, selectMachine,
      infraView, setInfraView, mobileTab, setMobileTab, previewTab, setPreviewTab, drawerOpen, setDrawerOpen,
    }),
    [env, openPath, highlight, openFile, selected, selectionSource, selectMachine, infraView, mobileTab, previewTab, drawerOpen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppState outside AppStateProvider');
  return v;
}
