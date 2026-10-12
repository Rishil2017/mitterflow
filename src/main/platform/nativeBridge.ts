import { EventEmitter } from 'node:events';
import type { HoldShortcut } from '../../shared/settings';

export interface TargetInfo {
  token: string;
  pid: number;
  bundleId: string;
  appName: string;
  isSelf: boolean;
  axAvailable: boolean;
  role: string | null;
  subrole: string | null;
  secure: boolean;
  editable: boolean | null;
}

export type NativeInsertResult =
  | { ok: true; method: 'paste'; confirmed: true; clipboardRestored: boolean; elapsedMs: number }
  | { ok: false; reason: string; clipboardRestored?: boolean; clipboardChangedByOther?: boolean };

export interface NativePermissions {
  accessibility: boolean;
  inputMonitoring: boolean;
  secureInput: boolean;
}

/** Events: 'hotkey' ({id, state: 'down'|'up'|'chord', reason?}), 'tap' ({state}), 'wake', 'status' (running: boolean). */
export interface NativeBridge extends EventEmitter {
  readonly supported: boolean;
  readonly running: boolean;
  readonly holdShortcutActive: boolean;
  start(): Promise<void>;
  stop(): Promise<void>;
  permissions(): Promise<NativePermissions | null>;
  requestAccessibility(): Promise<void>;
  requestInputMonitoring(): Promise<void>;
  setHoldShortcuts(list: Array<{ id: string } & HoldShortcut>): Promise<boolean>;
  captureTarget(): Promise<TargetInfo | null>;
  verifyTarget(token: string): Promise<string | null>;
  releaseTarget(token: string): Promise<void>;
  insert(token: string, text: string, opts: { timeoutMs: number; restoreClipboard: boolean }): Promise<NativeInsertResult>;
}

/** Placeholder for platforms without a native helper yet (Windows). Everything reports "unsupported". */
export class UnsupportedBridge extends EventEmitter implements NativeBridge {
  readonly supported = false;
  readonly running = false;
  readonly holdShortcutActive = false;
  async start(): Promise<void> {}
  async stop(): Promise<void> {}
  async permissions(): Promise<NativePermissions | null> {
    return null;
  }
  async requestAccessibility(): Promise<void> {}
  async requestInputMonitoring(): Promise<void> {}
  async setHoldShortcuts(): Promise<boolean> {
    return false;
  }
  async captureTarget(): Promise<TargetInfo | null> {
    return null;
  }
  async verifyTarget(): Promise<string | null> {
    return 'unsupported_platform';
  }
  async releaseTarget(): Promise<void> {}
  async insert(): Promise<NativeInsertResult> {
    return { ok: false, reason: 'unsupported_platform' };
  }
}
