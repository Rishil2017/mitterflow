import { createContext, useContext } from 'react';
import type { AppStatus, Settings } from '../../shared/types';

export interface Toast {
  kind: 'info' | 'error';
  text: string;
}

export interface AppCtx {
  status: AppStatus;
  settings: Settings;
  updateSettings: (patch: unknown) => Promise<void>;
  refreshStatus: () => void;
  toast: (t: Toast) => void;
  navigate: (page: string) => void;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('AppContext missing');
  return ctx;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}
