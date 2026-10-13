import type { Language, Settings } from './settings';

export type SessionPhase = 'idle' | 'recording' | 'transcribing' | 'formatting' | 'inserting';

export type SessionTrigger = 'push-to-talk' | 'toggle' | 'ui' | 'test';

export interface StageTimings {
  /** Milliseconds measured inside the app; null when the stage did not run. */
  recordingMs: number | null;
  /** From stop request until the last audio chunk arrived from the capture window. */
  captureFinalizeMs: number | null;
  asrMs: number | null;
  formattingMs: number | null;
  insertionMs: number | null;
  /** Stop request → insertion finished (or result ready when nothing was inserted). */
  stopToDoneMs: number | null;
}

export type InsertOutcome =
  | { kind: 'inserted'; method: 'paste'; clipboardRestored: boolean }
  | { kind: 'copied'; reason: string }
  | { kind: 'not-inserted'; reason: string }
  | { kind: 'shown'; reason: string };

export interface DictationResult {
  sessionId: string;
  rawText: string;
  finalText: string;
  language: string | null;
  provider: string;
  model: string;
  cleanup: 'raw' | 'offline' | 'llm' | 'offline-fallback';
  cleanupNote: string | null;
  insert: InsertOutcome;
  targetApp: string | null;
  timings: StageTimings;
  audioDurationMs: number;
  createdAt: string;
}

export interface OverlayState {
  phase: SessionPhase | 'error' | 'done' | 'cancelled' | 'hidden';
  message: string | null;
  level: number; // 0..1 microphone level, real measurement
  elapsedMs: number;
  trigger: SessionTrigger | null;
  canCopy: boolean;
}

export type ProviderReadiness =
  | { state: 'ready'; detail: string }
  | { state: 'starting'; detail: string }
  | { state: 'not-configured'; detail: string }
  | { state: 'error'; detail: string };

export interface PermissionState {
  platform: NodeJS.Platform;
  microphone: 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown';
  accessibility: boolean | null;
  inputMonitoring: boolean | null;
  secureInput: boolean | null;
  helperRunning: boolean;
  holdShortcutActive: boolean;
}

export interface AppStatus {
  phase: SessionPhase;
  sessionId: string | null;
  asr: { mode: 'local' | 'cloud'; label: string; readiness: ProviderReadiness };
  cleanup: { label: string; usesNetwork: boolean };
  permissions: PermissionState;
  shortcuts: { pushToTalk: string | null; toggle: string | null; pasteLast: string | null; errors: string[] };
  lastResult: DictationResult | null;
  lastError: string | null;
  demoMode: boolean;
}

export interface HistoryEntry {
  id: string;
  createdAt: string;
  rawText: string;
  finalText: string;
  language: string | null;
  provider: string;
  model: string;
  cleanup: string;
  targetApp: string | null;
  insertOutcome: string;
  audioDurationMs: number;
  timings: StageTimings;
  hasAudio: boolean;
}

export interface DictionaryEntry {
  id: string;
  /** What the recognizer tends to produce (or the term itself when only biasing recognition). */
  phrase: string;
  /** Preferred spelling written to the output. Empty means "recognition hint only". */
  replacement: string;
  caseSensitive: boolean;
  createdAt: string;
}

export interface Snippet {
  id: string;
  trigger: string;
  expansion: string;
  createdAt: string;
}

export interface ModelInfo {
  id: string;
  label: string;
  file: string;
  sizeBytes: number;
  sha256: string;
  url: string;
  notes: string;
  recommended: boolean;
  downloadable: boolean;
  language: 'gu' | 'hi' | 'ta' | 'te' | 'kn' | null;
  installed: boolean;
  verified: boolean | null;
}

export interface DownloadProgress {
  modelId: string;
  receivedBytes: number;
  totalBytes: number;
  state: 'downloading' | 'verifying' | 'done' | 'error' | 'cancelled';
  error: string | null;
}

export interface MicDevice {
  deviceId: string;
  label: string;
}

export type { Language, Settings };
