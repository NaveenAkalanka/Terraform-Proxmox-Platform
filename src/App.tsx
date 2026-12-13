import { AppStateProvider } from './state/AppState';
import { ApplyStateProvider } from './state/ApplyState';
import { TopBar } from './components/TopBar';
import { DesktopLayout } from './components/DesktopLayout';
import { MobileLayout } from './components/MobileLayout';
import { StatusBar } from './components/StatusBar';
import { useIsDesktop } from './hooks/useMedia';

function Shell() {
  const desktop = useIsDesktop();
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TopBar compact={!desktop} />
      {desktop ? <DesktopLayout /> : <MobileLayout />}
      {desktop && <StatusBar />}
    </div>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <ApplyStateProvider>
        <Shell />
      </ApplyStateProvider>
    </AppStateProvider>
  );
}
