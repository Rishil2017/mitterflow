import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { AsrError, type AsrProvider, type TranscribeOptions } from '../../src/main/asr/types';
import type { NativeBridge, NativeInsertResult, TargetInfo } from '../../src/main/platform/nativeBridge';
import { DictationController } from '../../src/main/session/dictationController';
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from '../../src/shared/settings';
import type { DictationResult, OverlayState } from '../../src/shared/types';

// Test doubles only — the app itself never uses these.
function speechPcm(ms = 1500): Int16Array {
  const n = (16000 * ms) / 1000;
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / 16000));
  return out;
}

class FakeAsr implements AsrProvider {
  readonly id = 'fake';
  readonly label = 'Fake';
  readonly isCloud = false;
  calls = 0;
  constructor(public impl: (opts: TranscribeOptions) => Promise<string>) {}
  readiness() {
    return { state: 'ready' as const, detail: 'ok' };
  }
  async warmUp() {}
  async transcribe(_wav: Buffer, opts: TranscribeOptions) {
    this.calls++;
    const text = await this.impl(opts);
    return { text, language: 'en', noSpeechProb: 0.01, provider: 'fake', model: 'fake-model' };
  }
  async dispose() {}
}

class FakeNative extends EventEmitter implements NativeBridge {
  readonly supported = true;
  readonly running = true;
  readonly holdShortcutActive = true;
  inserts: string[] = [];
  insertResult: NativeInsertResult = { ok: true, method: 'paste', confirmed: true, clipboardRestored: true, elapsedMs: 5 };
  target: TargetInfo | null = { token: 't1', pid: 1, bundleId: 'com.apple.TextEdit', appName: 'TextEdit', isSelf: false, axAvailable: true, role: 'AXTextArea', subrole: null, secure: false, editable: true };
  async start() {}
  async stop() {}
  async permissions() {
    return { accessibility: true, inputMonitoring: true, secureInput: false };
  }
  async requestAccessibility() {}
  async requestInputMonitoring() {}
  async setHoldShortcuts() {
    return true;
  }
  async captureTarget() {
    return this.target;
  }
  async verifyTarget() {
    return null;
  }
  async releaseTarget() {}
  async insert(_token: string, text: string) {
    this.inserts.push(text);
    return this.insertResult;
  }
}

function setup(over: { asr?: FakeAsr; settings?: Partial<Settings> | Record<string, unknown>; pcm?: Int16Array } = {}) {
  const native = new FakeNative();
  const asr = over.asr ?? new FakeAsr(async () => 'hello world this works');
  let settings = mergeSettings(DEFAULT_SETTINGS, over.settings ?? {});
  const clipboard: string[] = [];
  const history: DictationResult[] = [];
  const overlays: OverlayState[] = [];
  const captureCalls = { cancel: 0, stop: 0 };
  const controller = new DictationController({
    capture: {
      start: async () => ({ deviceLabel: 'Test mic', usedFallbackDevice: false }),
      stop: async () => {
        captureCalls.stop++;
        return over.pcm ?? speechPcm();
      },
      cancel: async () => {
        captureCalls.cancel++;
      },
    },
    native,
    getAsr: () => asr,
    getSettings: () => settings,
    getDictionary: () => [],
    getSnippets: () => [],
    getLlmKey: () => null,
    writeClipboard: (t) => clipboard.push(t),
    saveHistory: (r) => history.push(r),
    overlay: (s) => overlays.push(s),
    notify: () => {},
    log: () => {},
  });
  return { controller, native, asr, clipboard, history, overlays, captureCalls, setSettings: (p: unknown) => (settings = mergeSettings(settings, p)) };
}

describe('DictationController', () => {
  it('records, transcribes, cleans and inserts exactly once', async () => {
    const t = setup();
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.native.inserts).toEqual(['Hello world this works.']);
    expect(t.history).toHaveLength(1);
    expect(t.history[0].rawText).toBe('hello world this works');
    expect(t.history[0].timings.asrMs).not.toBeNull();
    expect(t.controller.machine.phase).toBe('idle');
  });

  it('cancelling during transcription never inserts, even when the result arrives later', async () => {
    let release!: (v: string) => void;
    const asr = new FakeAsr((opts) => new Promise((r) => {
      release = r;
      opts.signal.addEventListener('abort', () => undefined);
    }));
    const t = setup({ asr });
    await t.controller.start('toggle');
    const stopping = t.controller.stop();
    await vi.waitFor(() => expect(t.controller.machine.phase).toBe('transcribing'));
    await t.controller.cancel('Esc');
    release('late text that must not be inserted');
    await stopping;
    expect(t.native.inserts).toEqual([]);
    expect(t.history).toEqual([]);
    expect(t.controller.machine.phase).toBe('idle');
    expect(t.captureCalls.cancel).toBeGreaterThan(0); // microphone released
  });

  it('a new session after a cancelled one is unaffected by the old late result', async () => {
    let releaseOld!: (v: string) => void;
    let n = 0;
    const asr = new FakeAsr(() => (++n === 1 ? new Promise((r) => (releaseOld = r)) : Promise.resolve('second session text')));
    const t = setup({ asr });
    await t.controller.start('toggle');
    const first = t.controller.stop();
    await vi.waitFor(() => expect(t.controller.machine.phase).toBe('transcribing'));
    await t.controller.cancel();
    await t.controller.start('toggle');
    await t.controller.stop();
    releaseOld('first session text');
    await first;
    expect(t.native.inserts).toEqual(['Second session text.']);
  });

  it('ignores repeated rapid starts while busy', async () => {
    const t = setup();
    const ids = await Promise.all([t.controller.start('toggle'), t.controller.start('toggle'), t.controller.start('push-to-talk')]);
    expect(ids.filter(Boolean)).toHaveLength(1);
    await t.controller.stop();
    expect(t.native.inserts).toHaveLength(1);
  });

  it('rejects silent recordings without calling the recognizer', async () => {
    const t = setup({ pcm: new Int16Array(16000 * 2) });
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.asr.calls).toBe(0);
    expect(t.native.inserts).toEqual([]);
    expect(t.overlays.at(-1)?.message).toMatch(/No speech/);
  });

  it('rejects too-short taps', async () => {
    const t = setup({ pcm: speechPcm(100) });
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.asr.calls).toBe(0);
  });

  it('reports recognizer failures and returns to idle', async () => {
    const t = setup({ asr: new FakeAsr(async () => { throw new AsrError('Cloud rate limit reached.', 'rate-limit', true); }) });
    await t.controller.start('toggle');
    await t.controller.stop();
    expect(t.controller.machine.phase).toBe('idle');
    expect(t.controller.error).toMatch(/rate limit/);
    expect(t.native.inserts).toEqual([]);
  });

  it('keeps the transcript and offers Copy when insertion fails (focus changed)', async () => {
    const t = setup();
    t.native.insertResult = { ok: false, reason: 'focus_changed' };
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.controller.last?.finalText).toBe('Hello world this works.');
    expect(t.controller.last?.insert.kind).toBe('not-inserted');
    expect(t.overlays.at(-1)).toMatchObject({ phase: 'error', canCopy: true });
    expect(t.controller.copyLast()).toBe(true);
    expect(t.clipboard).toEqual(['Hello world this works.']);
    expect(t.native.inserts).toHaveLength(1); // no automatic retry → no double insertion
  });

  it('never types into a password field', async () => {
    const t = setup();
    t.native.target = { ...t.native.target!, secure: true, subrole: 'AXSecureTextField' };
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.native.inserts).toEqual([]);
    expect(t.controller.last?.insert.kind).toBe('not-inserted');
  });

  it('copies instead of typing when the target could not be captured', async () => {
    const t = setup();
    t.native.target = null;
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.native.inserts).toEqual([]);
    expect(t.clipboard).toEqual(['Hello world this works.']);
  });

  it('flattens newlines and strips trailing newline for terminal targets', async () => {
    const t = setup({ asr: new FakeAsr(async () => 'first build second test third deploy') });
    t.native.target = { ...t.native.target!, bundleId: 'com.apple.Terminal', appName: 'Terminal' };
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.native.inserts[0]).not.toContain('\n');
  });

  it('raw mode inserts recognizer text unchanged and skips formatting', async () => {
    const t = setup({ settings: { output: { mode: 'raw' } } });
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.native.inserts).toEqual(['hello world this works']);
    expect(t.history[0].timings.formattingMs).toBeNull();
  });

  it('falls back to offline cleanup when the LLM fails, keeping a usable result', async () => {
    const t = setup({ settings: { output: { llm: { enabled: true, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'x' } } } });
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(t.history[0].cleanup).toBe('offline-fallback');
    expect(t.history[0].cleanupNote).toMatch(/Advanced cleanup failed/);
    expect(t.native.inserts).toEqual(['Hello world this works.']);
  });

  it('chord on the hold key shortly after pressing discards the recording', async () => {
    const t = setup();
    t.controller.onHotkey('down');
    await vi.waitFor(() => expect(t.controller.machine.phase).toBe('recording'));
    t.controller.onHotkey('chord');
    await vi.waitFor(() => expect(t.controller.machine.phase).toBe('idle'));
    t.controller.onHotkey('up');
    expect(t.asr.calls).toBe(0);
  });

  it('passes the selected script hint and language to the recognizer, never instructions', async () => {
    let seen: TranscribeOptions | null = null;
    const t = setup({ asr: new FakeAsr(async (o) => ((seen = o), 'ठीक है')), settings: { asr: { language: 'hi', hindiScript: 'mixed' } } });
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(seen!.language).toBe('hi');
    expect(seen!.prompt).toContain('meeting');
    expect(seen!.translateToEnglish).toBe(false);
    t.setSettings({ asr: { hindiScript: 'devanagari' } });
    await t.controller.start('push-to-talk');
    await t.controller.stop();
    expect(seen!.prompt).toBe('');
  });

  it('test dictation shows the result and never inserts', async () => {
    const t = setup();
    await t.controller.start('test');
    await t.controller.stop();
    expect(t.native.inserts).toEqual([]);
    expect(t.history).toEqual([]);
    expect(t.controller.last?.insert.kind).toBe('shown');
  });
});
