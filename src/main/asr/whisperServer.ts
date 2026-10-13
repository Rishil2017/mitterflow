import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import type { ProviderReadiness } from '../../shared/types';
import { decodeWav, encodeWav } from '../audio/wav';
import { splitAtPauses, splitIntoPhrases } from '../audio/chunk';
import { AsrError, stripNonSpeechTags, type AsrProvider, type TranscribeOptions, type Transcript } from './types';

/** whisper.cpp reports full language names in verbose_json. */
const LANGUAGE_CODES: Record<string, string> = { english: 'en', hindi: 'hi', gujarati: 'gu', urdu: 'ur', marathi: 'mr', bengali: 'bn', punjabi: 'pa', tamil: 'ta', telugu: 'te', sanskrit: 'sa', nepali: 'ne' };

export function languageCode(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = name.toLowerCase();
  return LANGUAGE_CODES[n] ?? (n.length <= 3 ? n : n);
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

export interface WhisperServerOptions {
  binaryPath: string;
  modelPath: string;
  modelLabel: string;
  threads: number;
  log: (msg: string) => void;
  /** Max time to wait for the model to load. */
  loadTimeoutMs?: number;
  /** Records the sidecar pid so a server orphaned by a crash can be cleaned up on the next launch. */
  pidFile?: string;
  /** Recordings longer than this are recognized in pieces split at pauses. */
  maxChunkSec?: number;
  /** Recognize each spoken phrase separately (for models fine-tuned without timestamps, which stop at pauses). */
  phraseSegmentation?: boolean;
  /**
   * Shrink the encoder window to the audio length (whisper.cpp `audio_ctx`) instead of always encoding 30 s.
   * Much faster for short phrases; only enabled for models where it was measured not to hurt accuracy.
   */
  fitAudioContext?: boolean;
  /**
   * Disable whisper's temperature fallback (re-decoding at higher temperatures when confidence is low).
   * Fine-tuned specialist models trigger it constantly, which made a 5 s phrase take ~7 s instead of ~2 s.
   */
  noTemperatureFallback?: boolean;
}

/** Kill a whisper-server left behind by a previous crash (only if the pid still belongs to whisper-server). */
export function reapOrphanedServer(pidFile: string, binaryPath: string): boolean {
  try {
    if (!existsSync(pidFile)) return false;
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    unlinkSync(pidFile);
    if (!Number.isInteger(pid) || pid <= 1) return false;
    const cmd = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim();
    if (!cmd.startsWith(binaryPath)) return false;
    process.kill(pid, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

/**
 * Local recognition through a whisper.cpp `whisper-server` sidecar bound to 127.0.0.1 on a random port.
 * The model stays loaded between dictations (warm); the process is restarted if it exits.
 */
export class WhisperServerProvider implements AsrProvider {
  readonly id = 'whisper.cpp';
  readonly isCloud = false;
  private proc: ChildProcess | null = null;
  private port = 0;
  private state: ProviderReadiness = { state: 'not-configured', detail: 'Not started' };
  private starting: Promise<void> | null = null;
  private stderrTail: string[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor(private readonly opts: WhisperServerOptions) {
    if (!existsSync(opts.binaryPath)) this.state = { state: 'error', detail: `whisper-server binary missing at ${opts.binaryPath}` };
    else if (!existsSync(opts.modelPath)) this.state = { state: 'not-configured', detail: 'Model file not installed' };
    else this.state = { state: 'starting', detail: 'Model not loaded yet' };
  }

  get label(): string {
    return `Local · whisper.cpp · ${this.opts.modelLabel}`;
  }

  get modelPath(): string {
    return this.opts.modelPath;
  }

  readiness(): ProviderReadiness {
    return this.state;
  }

  async warmUp(): Promise<void> {
    if (this.proc && this.state.state === 'ready') return;
    if (this.starting) return this.starting;
    this.starting = this.start().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async start(): Promise<void> {
    if (this.disposed) throw new AsrError('Provider disposed', 'cancelled');
    if (!existsSync(this.opts.binaryPath)) {
      this.state = { state: 'error', detail: `whisper-server binary missing at ${this.opts.binaryPath}` };
      throw new AsrError(this.state.detail, 'not-configured');
    }
    if (!existsSync(this.opts.modelPath)) {
      this.state = { state: 'not-configured', detail: 'Model file not installed' };
      throw new AsrError('The speech model is not installed. Download one in Settings → Speech model.', 'not-configured');
    }
    this.port = await freePort();
    this.state = { state: 'starting', detail: `Loading ${this.opts.modelLabel}…` };
    this.stderrTail = [];
    const args = ['--host', '127.0.0.1', '--port', String(this.port), '-m', this.opts.modelPath, '-t', String(this.opts.threads), '-nlp', '--public', '/nonexistent-mitterflow'];
    this.opts.log(`starting whisper-server on 127.0.0.1:${this.port}`);
    const proc = spawn(this.opts.binaryPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = proc;
    if (this.opts.pidFile && proc.pid) writeFileSync(this.opts.pidFile, String(proc.pid));
    const remember = (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split('\n')) {
        if (!line.trim()) continue;
        this.stderrTail.push(line);
        if (this.stderrTail.length > 40) this.stderrTail.shift();
      }
    };
    proc.stdout?.on('data', remember);
    proc.stderr?.on('data', remember);
    const exited = new Promise<number | null>((resolve) => proc.once('exit', (code) => resolve(code)));
    proc.once('exit', (code, signal) => {
      if (this.proc === proc) this.proc = null;
      if (this.opts.pidFile && existsSync(this.opts.pidFile) && readFileSync(this.opts.pidFile, 'utf8').trim() === String(proc.pid)) unlinkSync(this.opts.pidFile);
      if (!this.disposed) {
        const detail = `whisper-server exited (${signal ?? code}). ${this.lastError()}`.trim();
        this.state = { state: 'error', detail };
        this.opts.log(detail);
      }
    });
    proc.once('error', (err) => {
      this.state = { state: 'error', detail: `Could not start whisper-server: ${err.message}` };
    });

    const deadline = Date.now() + (this.opts.loadTimeoutMs ?? 180_000);
    while (Date.now() < deadline) {
      const raced = await Promise.race([exited.then(() => 'exited' as const), sleep(250).then(() => 'tick' as const)]);
      if (raced === 'exited') {
        const detail = `The speech model failed to load. ${this.lastError()}`.trim();
        this.state = { state: 'error', detail };
        throw new AsrError(detail, 'model-load');
      }
      try {
        const res = await fetch(`http://127.0.0.1:${this.port}/health`, { signal: AbortSignal.timeout(1000) });
        if (res.ok) {
          this.state = { state: 'ready', detail: `${this.opts.modelLabel} loaded` };
          this.opts.log('whisper-server ready');
          return;
        }
      } catch {
        // not listening yet
      }
    }
    this.kill();
    this.state = { state: 'error', detail: 'Timed out loading the speech model.' };
    throw new AsrError(this.state.detail, 'model-load');
  }

  private lastError(): string {
    const interesting = this.stderrTail.filter((l) => /error|failed|invalid|unable|cannot/i.test(l));
    return (interesting.length ? interesting : this.stderrTail).slice(-3).join(' | ');
  }

  /**
   * Long recordings are split at pauses into pieces of at most `maxChunkSec` and recognized in order,
   * so scripts that need many tokens per letter (Gujarati, Devanagari) are not truncated at 448 tokens.
   */
  async transcribe(wav: Buffer, opts: TranscribeOptions): Promise<Transcript> {
    const maxChunkSec = this.opts.maxChunkSec ?? 12;
    let samples: Int16Array;
    try {
      samples = decodeWav(wav).samples;
    } catch {
      return this.transcribeOne(wav, opts);
    }
    const pieces = this.opts.phraseSegmentation ? splitIntoPhrases(samples, { maxSec: maxChunkSec }) : splitAtPauses(samples, { maxSec: maxChunkSec });
    if (pieces.length === 1) return this.transcribeOne(wav, opts, samples.length / 16000);
    const results: Transcript[] = [];
    for (const piece of pieces) {
      if (opts.signal.aborted) throw new AsrError('Cancelled', 'cancelled');
      results.push(await this.transcribeOne(encodeWav(piece), opts, piece.length / 16000));
    }
    const probs = results.map((r) => r.noSpeechProb).filter((p): p is number => p !== null);
    return {
      text: results.map((r) => r.text).filter(Boolean).join(' '),
      language: results.find((r) => r.language)?.language ?? null,
      noSpeechProb: probs.length ? Math.min(...probs) : null,
      provider: results[0].provider,
      model: results[0].model,
    };
  }

  private async transcribeOne(wav: Buffer, opts: TranscribeOptions, seconds?: number): Promise<Transcript> {
    // whisper-server processes one request at a time; serialize to keep cancellation simple.
    const run = async (): Promise<Transcript> => {
      if (opts.signal.aborted) throw new AsrError('Cancelled', 'cancelled');
      await this.warmUp();
      if (opts.signal.aborted) throw new AsrError('Cancelled', 'cancelled');
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'audio.wav');
      form.append('response_format', 'verbose_json');
      form.append('temperature', '0');
      if (this.opts.noTemperatureFallback) form.append('temperature_inc', '0');
      // Dictation needs no timestamps; timestamp decoding also derails models fine-tuned without them.
      if (process.env.MITTERFLOW_TIMESTAMPS !== '1') form.append('no_timestamps', 'true');
      form.append('language', opts.language || 'auto');
      if (opts.prompt) form.append('prompt', opts.prompt);
      if (opts.translateToEnglish) form.append('translate', 'true');
      if (this.opts.fitAudioContext && seconds && seconds < 28) {
        // 50 encoder frames per second of audio, plus a little headroom (1500 = the full 30 s window).
        form.append('audio_ctx', String(Math.min(1500, Math.ceil(seconds * 50) + 64)));
      }
      if (opts.beamSize && opts.beamSize > 1) {
        form.append('beam_size', String(opts.beamSize));
        form.append('best_of', String(opts.beamSize));
      }
      let res: Response;
      try {
        res = await fetch(`http://127.0.0.1:${this.port}/inference`, { method: 'POST', body: form, signal: opts.signal });
      } catch (err) {
        if (opts.signal.aborted) throw new AsrError('Cancelled', 'cancelled');
        throw new AsrError(`Local recognizer unavailable: ${(err as Error).message}`, 'network', true);
      }
      if (!res.ok) throw new AsrError(`Local recognizer error ${res.status}: ${(await res.text()).slice(0, 200)}`, 'server');
      const body = (await res.json()) as { text?: string; language?: string; segments?: Array<{ no_speech_prob?: number }>; error?: string };
      if (body.error) throw new AsrError(`Local recognizer error: ${body.error}`, 'server');
      const probs = (body.segments ?? []).map((s) => s.no_speech_prob).filter((p): p is number => typeof p === 'number');
      return {
        // U+FFFD appears when generation stops inside a multi-byte letter; never insert it.
        text: stripNonSpeechTags((body.text ?? '').replace(/\uFFFD/g, '')),
        language: languageCode(body.language),
        noSpeechProb: probs.length ? Math.min(...probs) : null,
        provider: 'whisper.cpp (local)',
        model: this.opts.modelLabel,
      };
    };
    const task = this.queue.then(run, run);
    this.queue = task.catch(() => undefined);
    return task;
  }

  private kill(): void {
    const proc = this.proc;
    this.proc = null;
    if (!proc || proc.exitCode !== null) return;
    proc.kill('SIGTERM');
    setTimeout(() => {
      if (proc.exitCode === null) proc.kill('SIGKILL');
    }, 2000).unref();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.kill();
    this.state = { state: 'not-configured', detail: 'Stopped' };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
