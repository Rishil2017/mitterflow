import { EventEmitter } from 'node:events';
import type { BrowserWindow, IpcMainEvent } from 'electron';
import { ipcMain } from 'electron';
import { CAPTURE_CHUNK_CHANNEL, CAPTURE_COMMAND_CHANNEL, CAPTURE_MESSAGE_CHANNEL } from '../../shared/channels';
import type { MicDevice } from '../../shared/types';
import { concatPcm } from './wav';

export class CaptureError extends Error {
  constructor(
    message: string,
    readonly code: 'permission-denied' | 'no-device' | 'device-busy' | 'device-lost' | 'capture-failed' | 'timeout' | 'not-ready',
  ) {
    super(message);
  }
}

interface ActiveCapture {
  sessionId: string;
  chunks: Int16Array[];
  startedAt: number;
}

/**
 * Main-process side of microphone capture. Audio is captured in a hidden, sandboxed renderer
 * (Chromium media stack) and streamed here as 16 kHz Int16 PCM. Chunks are only accepted for
 * the live session id; everything else is dropped.
 *
 * Events: 'level' (sessionId, 0..1), 'device-lost' (sessionId), 'devices-changed'.
 */
export class CaptureController extends EventEmitter {
  private active: ActiveCapture | null = null;
  private waiters = new Map<string, { resolve: (msg: Record<string, unknown>) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();

  constructor(private readonly getWindow: () => BrowserWindow | null) {
    super();
    ipcMain.on(CAPTURE_CHUNK_CHANNEL, (e: IpcMainEvent, sessionId: unknown, pcm: unknown, rms: unknown) => {
      if (!this.fromCaptureWindow(e)) return;
      if (!this.active || sessionId !== this.active.sessionId) return;
      // Structured clone may deliver an ArrayBuffer or a typed view depending on the Electron version.
      const bytes = pcm instanceof ArrayBuffer ? new Uint8Array(pcm) : ArrayBuffer.isView(pcm) ? new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength) : null;
      if (!bytes || bytes.byteLength % 2 !== 0 || bytes.byteLength > 64_000) return;
      const copy = bytes.slice();
      this.active.chunks.push(new Int16Array(copy.buffer, 0, copy.byteLength / 2));
      const level = typeof rms === 'number' && Number.isFinite(rms) ? Math.min(1, Math.sqrt(Math.max(0, rms)) * 1.6) : 0;
      this.emit('level', sessionId, level);
    });
    ipcMain.on(CAPTURE_MESSAGE_CHANNEL, (e: IpcMainEvent, msg: unknown) => {
      if (!this.fromCaptureWindow(e) || !msg || typeof msg !== 'object') return;
      this.onMessage(msg as Record<string, unknown>);
    });
  }

  private fromCaptureWindow(e: IpcMainEvent): boolean {
    const win = this.getWindow();
    return !!win && !win.isDestroyed() && e.sender.id === win.webContents.id;
  }

  private onMessage(msg: Record<string, unknown>): void {
    const type = String(msg.type);
    const sessionId = typeof msg.sessionId === 'string' ? msg.sessionId : null;
    if (type === 'devices-changed') {
      this.emit('devices-changed');
      return;
    }
    if (type === 'error' && msg.code === 'device-lost' && sessionId && this.active?.sessionId === sessionId) {
      this.emit('device-lost', sessionId);
      return;
    }
    const key = type === 'devices' ? 'devices' : `${sessionId}`;
    const waiter = this.waiters.get(key);
    if (!waiter) return;
    this.waiters.delete(key);
    clearTimeout(waiter.timer);
    if (type === 'error') {
      waiter.reject(new CaptureError(String(msg.message ?? 'Microphone error'), (msg.code as CaptureError['code']) ?? 'capture-failed'));
    } else {
      waiter.resolve(msg);
    }
  }

  private send(cmd: Record<string, unknown>): void {
    const win = this.getWindow();
    if (!win || win.isDestroyed()) throw new CaptureError('Audio capture is not ready yet.', 'not-ready');
    win.webContents.send(CAPTURE_COMMAND_CHANNEL, cmd);
  }

  private wait(key: string, timeoutMs: number): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(key);
        reject(new CaptureError('The microphone did not respond in time.', 'timeout'));
      }, timeoutMs);
      this.waiters.set(key, { resolve, reject, timer });
    });
  }

  get recordingSessionId(): string | null {
    return this.active?.sessionId ?? null;
  }

  async start(sessionId: string, deviceId: string | null): Promise<{ deviceLabel: string; usedFallbackDevice: boolean }> {
    if (this.active) await this.cancel(this.active.sessionId);
    this.active = { sessionId, chunks: [], startedAt: Date.now() };
    const started = this.wait(sessionId, 8000);
    try {
      this.send({ type: 'start', sessionId, deviceId });
      const msg = await started;
      return { deviceLabel: String(msg.deviceLabel ?? ''), usedFallbackDevice: !!msg.usedFallbackDevice };
    } catch (err) {
      if (this.active?.sessionId === sessionId) this.active = null;
      throw err;
    }
  }

  /** Stop recording and return all audio captured for the session. */
  async stop(sessionId: string): Promise<Int16Array> {
    if (!this.active || this.active.sessionId !== sessionId) return new Int16Array(0);
    const stopped = this.wait(sessionId, 3000);
    try {
      this.send({ type: 'stop', sessionId });
      await stopped;
    } catch {
      // Keep whatever audio arrived before the timeout.
    }
    const pcm = concatPcm(this.active?.sessionId === sessionId ? this.active.chunks : []);
    if (this.active?.sessionId === sessionId) this.active = null;
    return pcm;
  }

  /** Stop recording and discard the audio. Always releases the microphone. */
  async cancel(sessionId: string): Promise<void> {
    if (this.active?.sessionId === sessionId) this.active = null;
    const stopped = this.wait(sessionId, 2000);
    try {
      this.send({ type: 'cancel', sessionId });
      await stopped;
    } catch {
      // window gone or timed out — nothing more to release from here
    }
  }

  async listDevices(): Promise<MicDevice[]> {
    const pending = this.wait('devices', 3000);
    this.send({ type: 'list-devices' });
    const msg = await pending;
    return (msg.devices as MicDevice[]) ?? [];
  }
}
