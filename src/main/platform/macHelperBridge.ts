import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { HoldShortcut } from '../../shared/settings';
import type { NativeBridge, NativeInsertResult, NativePermissions, TargetInfo } from './nativeBridge';

const BACKOFF_MS = [500, 1000, 2000, 5000, 10000];

/**
 * Supervises the Swift helper (`resources/bin/mitterflow-helper`) and speaks its
 * newline-delimited JSON protocol. The helper is restarted with backoff if it exits.
 */
export class MacHelperBridge extends EventEmitter implements NativeBridge {
  readonly supported = true;
  private proc: ChildProcess | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; timer: NodeJS.Timeout }>();
  private stopping = false;
  private restarts = 0;
  private lastShortcuts: Array<{ id: string } & HoldShortcut> = [];
  private tapActive = false;

  constructor(
    private readonly binaryPath: string,
    private readonly log: (msg: string) => void,
  ) {
    super();
  }

  get running(): boolean {
    return !!this.proc && this.proc.exitCode === null;
  }

  get holdShortcutActive(): boolean {
    return this.running && this.tapActive;
  }

  async start(): Promise<void> {
    if (this.running) return;
    if (!existsSync(this.binaryPath)) {
      this.log(`helper binary missing: ${this.binaryPath}`);
      return;
    }
    this.stopping = false;
    const proc = spawn(this.binaryPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;
    const ready = new Promise<void>((resolve) => {
      const onReady = () => resolve();
      this.once('ready', onReady);
      setTimeout(() => {
        this.off('ready', onReady);
        resolve();
      }, 3000).unref();
    });
    createInterface({ input: proc.stdout! }).on('line', (line) => this.onLine(line));
    createInterface({ input: proc.stderr! }).on('line', (line) => this.log(line));
    proc.on('exit', (code, signal) => {
      if (this.proc === proc) this.proc = null;
      this.tapActive = false;
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.resolve({ ok: false, reason: 'helper_exited' });
      }
      this.pending.clear();
      this.emit('status', false);
      if (this.stopping) return;
      const delay = BACKOFF_MS[Math.min(this.restarts, BACKOFF_MS.length - 1)];
      this.restarts++;
      this.log(`helper exited (${signal ?? code}); restarting in ${delay} ms`);
      setTimeout(() => {
        void this.start().then(() => (this.lastShortcuts.length ? this.setHoldShortcuts(this.lastShortcuts) : undefined));
      }, delay).unref();
    });
    proc.on('error', (err) => this.log(`helper spawn error: ${err.message}`));
    await ready;
    this.emit('status', true);
    // Reset backoff once the helper has stayed up for a minute.
    setTimeout(() => {
      if (this.proc === proc) this.restarts = 0;
    }, 60_000).unref();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    const proc = this.proc;
    if (!proc) return;
    proc.stdin?.end(); // helper exits when stdin closes
    await new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        proc.kill('SIGKILL');
        resolve();
      }, 1500);
      proc.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }

  private onLine(line: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch {
      this.log(`helper sent non-JSON output (${line.length} bytes)`);
      return;
    }
    if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      p.resolve(msg);
      return;
    }
    switch (msg.evt) {
      case 'ready':
        this.emit('ready', msg);
        break;
      case 'hotkey':
        this.emit('hotkey', msg);
        break;
      case 'tap':
        this.tapActive = msg.state === 'active' || msg.state === 'reenabled';
        this.emit('tap', msg);
        break;
      case 'wake':
        this.emit('wake');
        break;
      default:
        break;
    }
  }

  private request(cmd: string, payload: Record<string, unknown> = {}, timeoutMs = 3000): Promise<Record<string, unknown>> {
    const proc = this.proc;
    if (!proc || !proc.stdin || proc.exitCode !== null) return Promise.resolve({ ok: false, reason: 'helper_not_running' });
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, reason: 'helper_timeout' });
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      proc.stdin!.write(JSON.stringify({ id, cmd, ...payload }) + '\n');
    });
  }

  async permissions(): Promise<NativePermissions | null> {
    const r = await this.request('permissions');
    if (!r.ok) return null;
    return { accessibility: !!r.accessibility, inputMonitoring: !!r.inputMonitoring, secureInput: !!r.secureInput };
  }

  async requestAccessibility(): Promise<void> {
    await this.request('requestAccessibility');
  }

  async requestInputMonitoring(): Promise<void> {
    await this.request('requestInputMonitoring', {}, 10_000);
  }

  async setHoldShortcuts(list: Array<{ id: string } & HoldShortcut>): Promise<boolean> {
    this.lastShortcuts = list;
    const r = await this.request('setHoldShortcuts', { shortcuts: list });
    this.tapActive = !!r.tapActive;
    return this.tapActive;
  }

  async captureTarget(): Promise<TargetInfo | null> {
    const r = await this.request('captureTarget', {}, 1500);
    if (!r.ok || !r.target) return null;
    const target = r.target as TargetInfo;
    // The frontmost process is Mitterflow's main process (the helper's parent), not the helper itself.
    return { ...target, isSelf: target.isSelf || target.pid === process.pid };
  }

  async verifyTarget(token: string): Promise<string | null> {
    const r = await this.request('verifyTarget', { token });
    return r.ok ? null : String(r.reason ?? 'unknown');
  }

  async releaseTarget(token: string): Promise<void> {
    await this.request('releaseTarget', { token });
  }

  async insert(token: string, text: string, opts: { timeoutMs: number; restoreClipboard: boolean }): Promise<NativeInsertResult> {
    const r = await this.request('insert', { token, text, timeoutMs: opts.timeoutMs, restoreClipboard: opts.restoreClipboard }, opts.timeoutMs + 3000);
    if (r.ok && r.confirmed) {
      return { ok: true, method: 'paste', confirmed: true, clipboardRestored: !!r.clipboardRestored, elapsedMs: Number(r.elapsedMs ?? 0) };
    }
    return {
      ok: false,
      reason: String(r.reason ?? 'unknown'),
      clipboardRestored: r.clipboardRestored as boolean | undefined,
      clipboardChangedByOther: r.clipboardChangedByOther as boolean | undefined,
    };
  }
}
