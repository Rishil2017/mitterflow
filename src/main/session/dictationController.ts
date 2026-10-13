import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Settings } from '../../shared/settings';
import type { DictationResult, DictionaryEntry, InsertOutcome, OverlayState, SessionTrigger, Snippet, StageTimings } from '../../shared/types';
import { AsrError, type AsrProvider, type Transcript } from '../asr/types';
import { checkSpeechPresence, durationMs, encodeWav } from '../audio/wav';
import type { NativeBridge, TargetInfo } from '../platform/nativeBridge';
import { dictionaryPrompt } from '../text/dictionary';
import { llmRewrite } from '../text/llmCleanup';
import { isTerminalApp, prepareForInsertion, runOfflinePipeline } from '../text/pipeline';
import { applyDictionary, applySnippets } from '../text/dictionary';
import { SessionMachine } from './sessionMachine';

export interface CapturePort {
  start(sessionId: string, deviceId: string | null): Promise<{ deviceLabel: string; usedFallbackDevice: boolean }>;
  stop(sessionId: string): Promise<Int16Array>;
  cancel(sessionId: string): Promise<void>;
}

export interface ControllerDeps {
  capture: CapturePort;
  native: NativeBridge;
  getAsr: () => AsrProvider;
  getSettings: () => Settings;
  getDictionary: () => DictionaryEntry[];
  getSnippets: () => Snippet[];
  getLlmKey: () => string | null;
  writeClipboard: (text: string) => void;
  saveHistory: (result: DictationResult, wav: Buffer | null) => void;
  overlay: (state: OverlayState) => void;
  notify: (title: string, body: string) => void;
  log: (msg: string) => void;
  now?: () => number;
}

interface LiveSession {
  id: string;
  trigger: SessionTrigger;
  startedAt: number;
  target: Promise<TargetInfo | null>;
  abort: AbortController;
  maxTimer: NodeJS.Timeout | null;
}

/** Languages written in Latin script, for which Latin dictionary terms are useful recognizer hints. */
const LATIN_SCRIPT_LANGUAGES = new Set(['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'tr', 'id', 'ms', 'vi', 'tl', 'sv', 'no', 'nn', 'da', 'fi', 'is', 'cs', 'sk', 'sl', 'hu', 'ro', 'hr', 'bs', 'sq', 'lt', 'lv', 'et', 'ca', 'gl', 'eu', 'cy', 'br', 'oc', 'lb', 'fo', 'mt', 'la', 'az', 'uz', 'tk', 'jw', 'su', 'sw', 'yo', 'ha', 'so', 'sn', 'ln', 'mg', 'af', 'ht', 'mi', 'haw']);

export const MIXED_SCRIPT_HINT = 'कल की meeting 10 बजे है, please report ready रखना।';
export const ROMAN_SCRIPT_HINT = 'Haan, main kal office aaunga. Meeting 10 baje hai, please report ready rakhna.';

const HIDDEN: OverlayState = { phase: 'hidden', message: null, level: 0, elapsedMs: 0, trigger: null, canCopy: false };

/**
 * Orchestrates one dictation at a time through the explicit state machine. Every await is
 * followed by a check that the session is still current, so a cancelled or obsolete session
 * can never insert text.
 */
export class DictationController extends EventEmitter {
  readonly machine = new SessionMachine();
  private live: LiveSession | null = null;
  private lastResult: DictationResult | null = null;
  private lastError: string | null = null;
  private level = 0;
  private overlayTimer: NodeJS.Timeout | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: ControllerDeps) {
    super();
    this.now = deps.now ?? (() => performance.now());
    this.machine.onChange(() => this.emit('status'));
  }

  get last(): DictationResult | null {
    return this.lastResult;
  }

  get error(): string | null {
    return this.lastError;
  }

  get currentTrigger(): SessionTrigger | null {
    return this.live?.trigger ?? null;
  }

  // ---------- inputs ----------

  onHotkey(state: 'down' | 'up' | 'chord', reason?: string): void {
    const phase = this.machine.phase;
    if (state !== 'down' && this.live) this.deps.log(`hold-to-talk ${state}${reason ? ` (${reason})` : ''} after ${Math.round(this.now() - this.live.startedAt)} ms`);
    if (state === 'down') {
      if (phase === 'idle') void this.start('push-to-talk');
      else if (phase !== 'recording') this.flash('Still finishing the previous dictation…');
    } else if (state === 'up') {
      if (phase === 'recording' && this.live?.trigger === 'push-to-talk') void this.stop();
    } else if (state === 'chord') {
      // The push-to-talk modifier was used as part of a normal key combination (e.g. Option+E).
      if (phase === 'recording' && this.live?.trigger === 'push-to-talk' && this.now() - this.live.startedAt < 1500) {
        void this.cancel('Shortcut used for typing — dictation discarded.', true);
      }
    }
  }

  toggle(trigger: SessionTrigger = 'toggle'): void {
    const phase = this.machine.phase;
    if (phase === 'idle') void this.start(trigger);
    else if (phase === 'recording') void this.stop();
    else this.flash('Still finishing the previous dictation…');
  }

  setLevel(sessionId: string, level: number): void {
    if (this.live?.id === sessionId && this.machine.phase === 'recording') this.level = level;
  }

  /** The microphone vanished mid-recording: keep what was captured and transcribe it. */
  onDeviceLost(sessionId: string): void {
    if (this.live?.id === sessionId && this.machine.phase === 'recording') {
      this.deps.notify('Microphone disconnected', 'Mitterflow kept the audio recorded so far.');
      void this.stop();
    }
  }

  // ---------- session lifecycle ----------

  async start(trigger: SessionTrigger): Promise<string | null> {
    const settings = this.deps.getSettings();
    const asr = this.deps.getAsr();
    const ready = asr.readiness();
    if (ready.state === 'not-configured' || (ready.state === 'error' && !asr.isCloud && /missing|not installed/i.test(ready.detail))) {
      this.fail(null, `${asr.isCloud ? 'Cloud recognition' : 'Speech model'} not ready: ${ready.detail}`);
      return null;
    }
    const id = randomUUID();
    const res = this.machine.send({ type: 'start', sessionId: id });
    if (!res.accepted) {
      this.flash('Still finishing the previous dictation…');
      return null;
    }
    // Capture where the text should go *now*, before the user can switch apps.
    const target = trigger === 'test' ? Promise.resolve(null) : this.deps.native.captureTarget().catch(() => null);
    const live: LiveSession = { id, trigger, startedAt: this.now(), target, abort: new AbortController(), maxTimer: null };
    this.live = live;
    this.lastError = null;
    this.level = 0;
    this.startOverlayTicker();
    void asr.warmUp().catch(() => undefined); // load the model while the user speaks
    try {
      const tCap = this.now();
      const info = await this.deps.capture.start(id, settings.audio.deviceId);
      this.deps.log(`session ${id.slice(0, 8)} microphone open after ${Math.round(this.now() - tCap)} ms`);
      if (info.usedFallbackDevice) this.deps.notify('Microphone not found', `Using ${info.deviceLabel || 'the system default microphone'} instead.`);
    } catch (err) {
      if (this.machine.isCurrent(id)) this.fail(id, (err as Error).message);
      return null;
    }
    if (!this.machine.isCurrent(id, 'recording')) {
      await this.deps.capture.cancel(id);
      return null;
    }
    live.maxTimer = setTimeout(() => {
      if (this.machine.isCurrent(id, 'recording')) {
        this.deps.notify('Recording limit reached', `Stopped after ${settings.audio.maxRecordingSec} s.`);
        void this.stop();
      }
    }, settings.audio.maxRecordingSec * 1000);
    this.deps.log(`session ${id.slice(0, 8)} recording (${trigger})`);
    return id;
  }

  async stop(): Promise<void> {
    const live = this.live;
    if (!live || !this.machine.isCurrent(live.id, 'recording')) return;
    const id = live.id;
    const settings = this.deps.getSettings();
    const tStop = this.now();
    if (live.maxTimer) clearTimeout(live.maxTimer);
    this.machine.send({ type: 'stop', sessionId: id });
    this.pushOverlay('transcribing', 'Transcribing…');
    const timings: StageTimings = { recordingMs: tStop - live.startedAt, captureFinalizeMs: null, asrMs: null, formattingMs: null, insertionMs: null, stopToDoneMs: null };

    const pcm = await this.deps.capture.stop(id);
    timings.captureFinalizeMs = this.now() - tStop;
    if (!this.machine.isCurrent(id, 'transcribing')) return;

    const verdict = checkSpeechPresence(pcm, { minDurationMs: settings.audio.minDurationMs, silenceThresholdDb: settings.audio.silenceThresholdDb });
    if (!verdict.ok && verdict.reason === 'too-short' && (timings.recordingMs ?? 0) < 400) {
      // An accidental tap of the shortcut: end quietly instead of showing an error.
      this.fail(id, 'Recording too short.', `${verdict.detail} Key held ${Math.round(timings.recordingMs ?? 0)} ms.`, true);
      this.deps.overlay(HIDDEN);
      return;
    }
    if (!verdict.ok) {
      this.fail(id, verdict.reason === 'silent' ? 'No speech detected.' : 'Recording too short.', verdict.detail, true);
      return;
    }
    const wav = encodeWav(pcm);
    const audioMs = durationMs(pcm);

    // ---- transcribing ----
    const asr = this.deps.getAsr();
    let transcript: Transcript;
    const tAsr = this.now();
    try {
      transcript = await asr.transcribe(wav, {
        language: settings.asr.language,
        prompt: this.recognitionPrompt(settings),
        translateToEnglish: settings.asr.translateToEnglish,
        signal: live.abort.signal,
      });
    } catch (err) {
      if (!this.machine.isCurrent(id)) return;
      const e = err as AsrError;
      this.fail(id, e.code === 'cancelled' ? 'Cancelled.' : e.message);
      return;
    }
    timings.asrMs = this.now() - tAsr;
    if (!this.machine.isCurrent(id, 'transcribing')) return;
    const rawText = transcript.text.trim();
    if (!rawText || (transcript.noSpeechProb !== null && transcript.noSpeechProb > 0.85 && rawText.split(/\s+/).length <= 3)) {
      this.fail(id, 'No speech detected.', `Recognizer returned ${rawText ? 'likely non-speech' : 'no text'}.`, true);
      return;
    }

    // ---- formatting ----
    const formatting = settings.output.mode === 'clean';
    this.machine.send({ type: 'transcribed', sessionId: id, formatting });
    let finalText = rawText;
    let cleanup: DictationResult['cleanup'] = 'raw';
    let cleanupNote: string | null = null;
    if (formatting) {
      this.pushOverlay('formatting', 'Formatting…');
      const tFmt = this.now();
      const out = await this.format(rawText, settings, live.abort.signal, transcript.language);
      timings.formattingMs = this.now() - tFmt;
      if (!this.machine.isCurrent(id, 'formatting')) return;
      finalText = out.text;
      cleanup = out.cleanup;
      cleanupNote = out.note;
      this.machine.send({ type: 'formatted', sessionId: id });
    }

    // ---- inserting ----
    this.pushOverlay('inserting', 'Inserting…');
    const target = await live.target;
    if (!this.machine.isCurrent(id, 'inserting')) return;
    const tIns = this.now();
    const insert = await this.insert(id, live.trigger, target, finalText, settings);
    timings.insertionMs = this.now() - tIns;
    timings.stopToDoneMs = this.now() - tStop;
    if (!this.machine.isCurrent(id, 'inserting')) return;

    const result: DictationResult = {
      sessionId: id,
      rawText,
      finalText,
      language: transcript.language,
      provider: transcript.provider,
      model: transcript.model,
      cleanup,
      cleanupNote,
      insert,
      targetApp: target?.appName ?? null,
      timings,
      audioDurationMs: audioMs,
      createdAt: new Date().toISOString(),
    };
    this.lastResult = result;
    if (target) void this.deps.native.releaseTarget(target.token);
    try {
      if (live.trigger !== 'test') this.deps.saveHistory(result, settings.history.keepAudio ? wav : null);
    } catch (err) {
      this.deps.log(`history save failed: ${(err as Error).message}`);
    }
    this.machine.send({ type: 'inserted', sessionId: id });
    this.finish(result);
  }

  async cancel(reason = 'Cancelled.', quiet = false): Promise<void> {
    const live = this.live;
    if (!live || this.machine.phase === 'idle') return;
    const id = live.id;
    live.abort.abort();
    if (live.maxTimer) clearTimeout(live.maxTimer);
    this.machine.send({ type: 'cancel', sessionId: id, reason });
    this.live = null;
    this.stopOverlayTicker();
    await this.deps.capture.cancel(id); // always release the microphone
    void live.target.then((t) => t && this.deps.native.releaseTarget(t.token));
    this.deps.log(`session ${id.slice(0, 8)} cancelled: ${reason}`);
    if (quiet) this.deps.overlay(HIDDEN);
    else this.transient({ phase: 'cancelled', message: reason, level: 0, elapsedMs: 0, trigger: live.trigger, canCopy: false }, 1200);
  }

  /** Paste the last transcript into whatever is focused now (explicit user action). */
  async pasteLast(): Promise<void> {
    const last = this.lastResult;
    if (!last || this.machine.phase !== 'idle') return;
    const target = await this.deps.native.captureTarget();
    if (!target || target.isSelf) {
      this.deps.writeClipboard(last.finalText);
      this.transient({ phase: 'done', message: 'Copied last transcript', level: 0, elapsedMs: 0, trigger: null, canCopy: false }, 1500);
      return;
    }
    const settings = this.deps.getSettings();
    const outcome = await this.insert('paste-last', 'ui', target, last.finalText, settings);
    void this.deps.native.releaseTarget(target.token);
    if (outcome.kind !== 'inserted') this.showRecovery(outcome);
  }

  /** Re-run recognition + cleanup on retained audio. Never inserts; only allowed while idle. */
  async reprocess(wav: Buffer, audioDurationMs: number): Promise<DictationResult> {
    if (this.machine.phase !== 'idle') throw new Error('Finish the current dictation first.');
    const settings = this.deps.getSettings();
    const asr = this.deps.getAsr();
    const abort = new AbortController();
    const t0 = this.now();
    const transcript = await asr.transcribe(wav, {
      language: settings.asr.language,
      prompt: this.recognitionPrompt(settings),
      translateToEnglish: settings.asr.translateToEnglish,
      signal: abort.signal,
    });
    const asrMs = this.now() - t0;
    const t1 = this.now();
    const out = settings.output.mode === 'clean' ? await this.format(transcript.text, settings, abort.signal, transcript.language) : { text: transcript.text, cleanup: 'raw' as const, note: null };
    const formattingMs = settings.output.mode === 'clean' ? this.now() - t1 : null;
    return {
      sessionId: randomUUID(),
      rawText: transcript.text,
      finalText: out.text,
      language: transcript.language,
      provider: transcript.provider,
      model: transcript.model,
      cleanup: out.cleanup,
      cleanupNote: out.note,
      insert: { kind: 'shown', reason: 'Retry from saved audio' },
      targetApp: null,
      timings: { recordingMs: null, captureFinalizeMs: null, asrMs, formattingMs, insertionMs: null, stopToDoneMs: null },
      audioDurationMs,
      createdAt: new Date().toISOString(),
    };
  }

  copyLast(): boolean {
    if (!this.lastResult) return false;
    this.deps.writeClipboard(this.lastResult.finalText);
    return true;
  }

  // ---------- helpers ----------

  private recognitionPrompt(settings: Settings): string {
    const lang = settings.asr.language;
    const hindiScript = settings.asr.hindiScript;
    // Dictionary hints must match the script the output should be in (see dictionaryPrompt).
    const hintScript =
      lang === 'gu'
        ? 'gujarati'
        : lang === 'hi' && hindiScript === 'devanagari'
          ? 'devanagari'
          : lang === 'auto' || lang === 'hi'
            ? 'any'
            : LATIN_SCRIPT_LANGUAGES.has(lang)
              ? 'latin'
              : 'none';
    const vocab = dictionaryPrompt(this.deps.getDictionary(), 600, hintScript);
    const hindiish = lang === 'hi' || lang === 'auto';
    // A short example sentence in the desired script steers Whisper's output script. It is a hint, not an instruction.
    const scriptHint = !hindiish ? '' : hindiScript === 'mixed' ? MIXED_SCRIPT_HINT : hindiScript === 'roman' ? ROMAN_SCRIPT_HINT : '';
    return [scriptHint, vocab].filter(Boolean).join(' ');
  }

  private async format(raw: string, settings: Settings, signal: AbortSignal, language: string | null = null): Promise<{ text: string; cleanup: DictationResult['cleanup']; note: string | null }> {
    const dict = this.deps.getDictionary();
    const snippets = this.deps.getSnippets();
    if (settings.output.llm.enabled) {
      try {
        const rewritten = await llmRewrite(raw, {
          ...settings.output.llm,
          apiKey: this.deps.getLlmKey(),
          style: settings.output.style,
          technical: settings.output.technicalMode,
          signal,
        });
        const d = applyDictionary(rewritten, dict);
        const s = applySnippets(d.text, snippets);
        return { text: s.text, cleanup: 'llm', note: null };
      } catch (err) {
        if (signal.aborted) return { text: raw, cleanup: 'raw', note: 'cancelled' };
        const offline = runOfflinePipeline(raw, settings, dict, snippets, language);
        return { text: offline.text, cleanup: 'offline-fallback', note: `Advanced cleanup failed (${(err as Error).message}); used offline cleanup.` };
      }
    }
    try {
      const offline = runOfflinePipeline(raw, settings, dict, snippets, language);
      return { text: offline.text, cleanup: offline.cleanup, note: null };
    } catch (err) {
      return { text: raw, cleanup: 'raw', note: `Cleanup failed (${(err as Error).message}); kept the raw transcript.` };
    }
  }

  private async insert(sessionId: string, trigger: SessionTrigger, target: TargetInfo | null, text: string, settings: Settings): Promise<InsertOutcome> {
    if (trigger === 'test') return { kind: 'shown', reason: 'Test dictation' };
    if (!target) {
      this.deps.writeClipboard(text);
      return { kind: 'copied', reason: 'Could not identify the text field that was focused when recording started.' };
    }
    if (target.isSelf) return { kind: 'shown', reason: 'Dictated into Mitterflow' };
    if (target.secure) return { kind: 'not-inserted', reason: 'The focused field is a password field. Nothing was typed.' };
    if (settings.insertion.method === 'copy') {
      this.deps.writeClipboard(text);
      return { kind: 'copied', reason: 'Insertion mode is "copy to clipboard".' };
    }
    const prepared = prepareForInsertion(text, { terminal: isTerminalApp(target.bundleId), flattenNewlinesInTerminals: settings.insertion.flattenNewlinesInTerminals });
    const r = await this.deps.native.insert(target.token, prepared, { timeoutMs: settings.insertion.pasteTimeoutMs, restoreClipboard: settings.insertion.restoreClipboard });
    if (r.ok) return { kind: 'inserted', method: 'paste', clipboardRestored: r.clipboardRestored };
    this.deps.log(`insert ${sessionId.slice(0, 8)} not completed: ${r.reason}`);
    return { kind: 'not-inserted', reason: describeInsertFailure(r.reason, target.appName) };
  }

  private finish(result: DictationResult): void {
    this.live = null;
    this.stopOverlayTicker();
    this.emit('result', result);
    if (result.insert.kind === 'inserted' || result.insert.kind === 'shown') {
      this.transient({ phase: 'done', message: result.cleanupNote ? 'Inserted (offline cleanup)' : 'Done', level: 0, elapsedMs: 0, trigger: null, canCopy: false }, 700);
    } else {
      this.showRecovery(result.insert);
    }
  }

  private showRecovery(outcome: InsertOutcome): void {
    const message = outcome.kind === 'copied' ? `Copied to clipboard — ${outcome.reason}` : `Not inserted — ${'reason' in outcome ? outcome.reason : ''}`;
    this.lastError = message;
    this.emit('status');
    this.transient({ phase: 'error', message, level: 0, elapsedMs: 0, trigger: null, canCopy: outcome.kind !== 'copied' }, 8000);
  }

  private fail(sessionId: string | null, message: string, detail?: string, soft = false): void {
    if (sessionId) {
      const live = this.live;
      if (live?.id === sessionId) {
        live.abort.abort();
        if (live.maxTimer) clearTimeout(live.maxTimer);
        void live.target.then((t) => t && this.deps.native.releaseTarget(t.token));
        void this.deps.capture.cancel(sessionId);
        this.live = null;
      }
      this.machine.send({ type: 'fail', sessionId, reason: message });
    }
    this.stopOverlayTicker();
    this.lastError = soft ? null : message;
    this.deps.log(`session ${sessionId?.slice(0, 8) ?? '-'} failed: ${message}${detail ? ` (${detail})` : ''}`);
    this.emit('status');
    this.transient({ phase: 'error', message, level: 0, elapsedMs: 0, trigger: null, canCopy: false }, soft ? 1800 : 5000);
  }

  private flash(message: string): void {
    this.deps.log(message);
  }

  private pushOverlay(phase: OverlayState['phase'], message: string | null): void {
    const live = this.live;
    this.deps.overlay({
      phase,
      message,
      level: phase === 'recording' ? this.level : 0,
      elapsedMs: live ? this.now() - live.startedAt : 0,
      trigger: live?.trigger ?? null,
      canCopy: false,
    });
  }

  private startOverlayTicker(): void {
    this.stopOverlayTicker();
    this.pushOverlay('recording', null);
    this.overlayTimer = setInterval(() => {
      if (this.machine.phase === 'recording') this.pushOverlay('recording', null);
    }, 50);
  }

  private stopOverlayTicker(): void {
    if (this.overlayTimer) clearInterval(this.overlayTimer);
    this.overlayTimer = null;
  }

  private transientTimer: NodeJS.Timeout | null = null;
  private transient(state: OverlayState, ms: number): void {
    if (this.transientTimer) clearTimeout(this.transientTimer);
    this.deps.overlay(state);
    this.transientTimer = setTimeout(() => {
      if (this.machine.phase === 'idle') this.deps.overlay(HIDDEN);
    }, ms);
  }

  dismissOverlay(): void {
    if (this.machine.phase === 'idle') this.deps.overlay(HIDDEN);
  }
}

export function describeInsertFailure(reason: string, appName: string): string {
  switch (reason) {
    case 'app_changed':
      return `You switched away from ${appName}; the text was kept instead of typing into another window.`;
    case 'focus_changed':
      return `The focused field in ${appName} changed; the text was kept instead of typing somewhere unexpected.`;
    case 'focus_unknown':
      return `Could not confirm the focused field in ${appName}.`;
    case 'secure_field':
      return 'The focused field is a password field. Nothing was typed.';
    case 'secure_input_active':
      return 'Secure keyboard input is active (password field or Secure Keyboard Entry). Nothing was typed.';
    case 'accessibility_denied':
      return 'Mitterflow needs Accessibility permission to paste. Grant it in System Settings → Privacy & Security → Accessibility.';
    case 'paste_not_observed':
      return `${appName} did not accept the paste. Your previous clipboard was restored.`;
    case 'helper_not_running':
    case 'helper_exited':
    case 'helper_timeout':
      return 'The Mitterflow helper is not responding.';
    case 'unsupported_platform':
      return 'Direct insertion is not available on this platform yet.';
    default:
      return `Insertion failed (${reason}).`;
  }
}

