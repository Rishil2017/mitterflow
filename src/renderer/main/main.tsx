import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppStatus, Settings } from '../../shared/types';
import { call, onEvent } from './api';
import { AppContext, type Toast } from './context';
import { Home } from './pages/Home';
import { HistoryPage } from './pages/History';
import { DictionaryPage } from './pages/Dictionary';
import { SnippetsPage } from './pages/Snippets';
import { SettingsPage } from './pages/Settings';
import { Onboarding } from './pages/Onboarding';

type Page = 'home' | 'history' | 'dictionary' | 'snippets' | 'settings' | 'onboarding';

const NAV: Array<{ id: Page; label: string; icon: string }> = [
  { id: 'home', label: 'Home', icon: '⌂' },
  { id: 'history', label: 'History', icon: '☰' },
  { id: 'dictionary', label: 'Dictionary', icon: 'Aa' },
  { id: 'snippets', label: 'Snippets', icon: '❝' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
];

function App() {
  const [page, setPage] = useState<Page>('home');
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const refreshStatus = useCallback(() => {
    void call<AppStatus>('status.get').then(setStatus);
  }, []);
  const refreshSettings = useCallback(() => {
    void call<Settings>('settings.get').then(setSettings);
  }, []);

  const showToast = useCallback((t: Toast) => {
    setToast(t);
    window.setTimeout(() => setToast((cur) => (cur === t ? null : cur)), t.kind === 'error' ? 6000 : 2600);
  }, []);

  const updateSettings = useCallback(
    async (patch: unknown) => {
      try {
        const next = await call<Settings>('settings.update', patch);
        setSettings(next);
      } catch (err) {
        showToast({ kind: 'error', text: (err as Error).message });
      }
    },
    [showToast],
  );

  useEffect(() => {
    refreshStatus();
    refreshSettings();
    return onEvent((e) => {
      if (e.type === 'status') refreshStatus();
      if (e.type === 'settings-changed') refreshSettings();
      if (e.type === 'navigate') setPage(e.page as Page);
      if (e.type === 'result') refreshStatus();
    });
  }, [refreshStatus, refreshSettings]);

  // Keep polling permission state lightly so changes made in System Settings show up.
  useEffect(() => {
    const t = window.setInterval(refreshStatus, 4000);
    return () => window.clearInterval(t);
  }, [refreshStatus]);

  if (!status || !settings) return <div className="empty">Loading…</div>;

  const ctx = { status, settings, updateSettings, refreshStatus, toast: showToast, navigate: (p: string) => setPage(p as Page) };

  return (
    <AppContext.Provider value={ctx}>
      {page === 'onboarding' ? (
        <main className="main" style={{ paddingTop: 48 }}>
          <Onboarding onDone={() => setPage('home')} />
        </main>
      ) : (
        <div className="app">
          <nav className="sidebar" aria-label="Main">
            <div className="brand">
              <span className="brand-mark" aria-hidden="true">
                <i style={{ height: 7 }} />
                <i style={{ height: 13 }} />
                <i style={{ height: 18 }} />
                <i style={{ height: 13 }} />
                <i style={{ height: 7 }} />
              </span>
              Mitterflow
            </div>
            {NAV.map((n) => (
              <button key={n.id} className="nav-btn" aria-current={page === n.id ? 'page' : undefined} onClick={() => setPage(n.id)}>
                <span aria-hidden="true" style={{ width: 18, textAlign: 'center' }}>
                  {n.icon}
                </span>
                {n.label}
              </button>
            ))}
            <div className="sidebar-foot">
              <div className="row" style={{ gap: 6 }}>
                <span className={`badge ${status.asr.mode === 'cloud' ? 'warn' : 'ok'}`}>{status.asr.mode === 'cloud' ? 'Cloud' : 'Local'}</span>
                <ReadinessDot status={status} />
              </div>
            </div>
          </nav>
          <main className="main">
            {page === 'home' && <Home />}
            {page === 'history' && <HistoryPage />}
            {page === 'dictionary' && <DictionaryPage />}
            {page === 'snippets' && <SnippetsPage />}
            {page === 'settings' && <SettingsPage />}
          </main>
        </div>
      )}
      {toast && (
        <div className={`toast ${toast.kind === 'error' ? 'error' : ''}`} role="status" aria-live="polite">
          {toast.text}
        </div>
      )}
    </AppContext.Provider>
  );
}

function ReadinessDot({ status }: { status: AppStatus }) {
  const r = status.asr.readiness;
  const cls = r.state === 'ready' ? 'ok' : r.state === 'starting' ? 'warn' : 'danger';
  const label = r.state === 'ready' ? 'Ready' : r.state === 'starting' ? 'Loading' : r.state === 'not-configured' ? 'Setup needed' : 'Error';
  return (
    <span className={`badge ${cls}`} title={r.detail}>
      <span className="dot" />
      {label}
    </span>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
