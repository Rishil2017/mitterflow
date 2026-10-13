import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CloudAsrProvider } from '../../src/main/asr/cloudProvider';
import { AsrError } from '../../src/main/asr/types';
import { checkSpeechPresence, decodeWav, encodeWav } from '../../src/main/audio/wav';
import { looksLikeGgmlModel, MODEL_CATALOG, ModelManager } from '../../src/main/models/modelManager';
import { llmRewrite } from '../../src/main/text/llmCleanup';
import type { DownloadProgress } from '../../src/shared/types';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'mitterflow-prov-'));
  dirs.push(d);
  return d;
};

const wav = encodeWav(new Int16Array(1600));
const opts = (signal = new AbortController().signal) => ({ language: 'hi', prompt: 'Mitterflow', translateToEnglish: false, signal });

function cloud(fetchImpl: typeof fetch, key: string | null = 'sk-test-123') {
  return new CloudAsrProvider({ presetLabel: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini-transcribe', timeoutSec: 1, getApiKey: () => key, fetchImpl });
}

describe('cloud ASR adapter (mocked HTTP)', () => {
  it('sends audio, model, language and prompt with a bearer key', async () => {
    let seen: { url: string; auth: string; fields: Record<string, unknown> } | null = null;
    const p = cloud(async (url, init) => {
      const form = init!.body as FormData;
      seen = { url: String(url), auth: (init!.headers as Record<string, string>).Authorization, fields: Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : 'file'])) };
      return new Response(JSON.stringify({ text: 'नमस्ते [BLANK_AUDIO]' }), { status: 200 });
    });
    const r = await p.transcribe(wav, opts());
    expect(r.text).toBe('नमस्ते');
    expect(seen!.url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(seen!.auth).toBe('Bearer sk-test-123');
    expect(seen!.fields).toMatchObject({ file: 'file', model: 'gpt-4o-mini-transcribe', language: 'hi', prompt: 'Mitterflow' });
  });
  it('maps 401, 429 and 5xx to typed errors', async () => {
    await expect(cloud(async () => new Response('no', { status: 401 })).transcribe(wav, opts())).rejects.toMatchObject({ code: 'auth' });
    await expect(cloud(async () => new Response('slow down', { status: 429, headers: { 'retry-after': '20' } })).transcribe(wav, opts())).rejects.toMatchObject({ code: 'rate-limit' });
    await expect(cloud(async () => new Response('oops', { status: 503 })).transcribe(wav, opts())).rejects.toMatchObject({ code: 'server', retryable: true });
  });
  it('times out', async () => {
    const hang: typeof fetch = (_u, init) => new Promise((_r, j) => init!.signal!.addEventListener('abort', () => j(new Error('aborted'))));
    await expect(cloud(hang).transcribe(wav, opts())).rejects.toMatchObject({ code: 'timeout' });
  });
  it('reports cancellation distinctly', async () => {
    const ac = new AbortController();
    const hang: typeof fetch = (_u, init) => new Promise((_r, j) => init!.signal!.addEventListener('abort', () => j(new Error('aborted'))));
    const pending = cloud(hang).transcribe(wav, opts(ac.signal));
    ac.abort();
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' });
  });
  it('refuses to upload without a key and redacts keys in error bodies', async () => {
    await expect(cloud(async () => new Response('{}'), null).transcribe(wav, opts())).rejects.toBeInstanceOf(AsrError);
    await expect(cloud(async () => new Response('bad key sk-abcdef123', { status: 400 })).transcribe(wav, opts())).rejects.toThrow(/\[redacted\]/);
  });
});

describe('LLM rewrite (mocked HTTP)', () => {
  it('returns validated text and rejects an answer-like reply', async () => {
    const ok: typeof fetch = async () => new Response(JSON.stringify({ message: { content: 'I will pay 420, not 500.' } }));
    expect(await llmRewrite('um i will pay 420 not 500', { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'm', timeoutSec: 2, apiKey: null, style: 'none', technical: false, signal: new AbortController().signal, fetchImpl: ok })).toBe('I will pay 420, not 500.');
    const bad: typeof fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Sure! Paris is the capital of France and has many sights to see for visitors.' } }] }));
    await expect(llmRewrite('what is the capital of france', { provider: 'openai', baseUrl: 'https://x/v1', model: 'm', timeoutSec: 2, apiKey: 'k', style: 'none', technical: false, signal: new AbortController().signal, fetchImpl: bad })).rejects.toThrow(/rejected/);
  });
});

describe('audio helpers', () => {
  it('round-trips WAV and detects silence', () => {
    const pcm = new Int16Array(16000).map((_, i) => Math.round(6000 * Math.sin(i / 5)));
    const decoded = decodeWav(encodeWav(pcm));
    expect(decoded.sampleRate).toBe(16000);
    expect(Array.from(decoded.samples.slice(0, 5))).toEqual(Array.from(pcm.slice(0, 5)));
    expect(checkSpeechPresence(pcm, { minDurationMs: 300, silenceThresholdDb: -55 }).ok).toBe(true);
    expect(checkSpeechPresence(new Int16Array(16000), { minDurationMs: 300, silenceThresholdDb: -55 })).toMatchObject({ ok: false, reason: 'silent' });
  });
});

describe('model manager (mocked download)', () => {
  const payload = Buffer.concat([Buffer.from([0x6c, 0x6d, 0x67, 0x67]), Buffer.alloc(1000, 7)]);
  const entry = MODEL_CATALOG.find((m) => m.id === 'base-q5_1')!;
  const patched = () => {
    const orig = { ...entry };
    entry.sizeBytes = payload.length;
    entry.sha256 = createHash('sha256').update(payload).digest('hex');
    return () => Object.assign(entry, orig);
  };

  it('downloads with progress, verifies SHA-256 and installs atomically', async () => {
    const restore = patched();
    try {
      const dir = tmp();
      const events: DownloadProgress[] = [];
      const mm = new ModelManager(dir, (p) => events.push(p), async () => new Response(payload));
      await mm.download('base-q5_1');
      expect(mm.isInstalled('base-q5_1')).toBe(true);
      expect(events.at(-1)?.state).toBe('done');
      expect(looksLikeGgmlModel(join(dir, entry.file))).toBe(true);
      expect(await mm.verify('base-q5_1')).toBe(true);
    } finally {
      restore();
    }
  });

  it('deletes a corrupted download and reports an error', async () => {
    const restore = patched();
    try {
      const dir = tmp();
      const events: DownloadProgress[] = [];
      const corrupt = Buffer.from(payload);
      corrupt[100] ^= 0xff;
      const mm = new ModelManager(dir, (p) => events.push(p), async () => new Response(corrupt));
      await expect(mm.download('base-q5_1')).rejects.toThrow(/verification/);
      expect(existsSync(join(dir, entry.file))).toBe(false);
      expect(existsSync(join(dir, entry.file + '.part'))).toBe(false);
      expect(events.at(-1)?.state).toBe('error');
    } finally {
      restore();
    }
  });

  it('resumes a partial download with an HTTP Range request', async () => {
    const restore = patched();
    try {
      const dir = tmp();
      writeFileSync(join(dir, entry.file + '.part'), payload.subarray(0, 400));
      let range = '';
      const mm = new ModelManager(dir, () => {}, async (_u, init) => {
        range = (init!.headers as Record<string, string>).Range;
        return new Response(payload.subarray(400), { status: 206 });
      });
      await mm.download('base-q5_1');
      expect(range).toBe('bytes=400-');
      expect(readFileSync(join(dir, entry.file)).equals(payload)).toBe(true);
    } finally {
      restore();
    }
  });

  it('only lists multilingual models (no English-only .en files)', () => {
    expect(MODEL_CATALOG.every((m) => !/\.en[.-]/.test(m.file))).toBe(true);
  });
});

describe('pause-based chunking', () => {
  it('keeps short audio whole and splits long audio at the quietest point, losing no samples', async () => {
    const { splitAtPauses } = await import('../../src/main/audio/chunk');
    const sr = 16000;
    const loud = (sec: number) => Int16Array.from({ length: sec * sr }, (_, i) => Math.round(8000 * Math.sin(i / 3)));
    expect(splitAtPauses(loud(8))).toHaveLength(1);
    const audio = new Int16Array(30 * sr);
    audio.set(loud(9), 0);
    audio.set(loud(20), Math.round(9.5 * sr)); // 0.5 s pause at 9–9.5 s
    const pieces = splitAtPauses(audio, { maxSec: 12, minSec: 5 });
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((p) => p.length <= 12 * sr)).toBe(true);
    expect(pieces.reduce((n, p) => n + p.length, 0)).toBe(audio.length);
    expect(pieces[0].length / sr).toBeGreaterThan(9);
    expect(pieces[0].length / sr).toBeLessThan(9.6);
  });
});

describe('phrase segmentation', () => {
  it('cuts at pauses between phrases and keeps every sample', async () => {
    const { splitIntoPhrases } = await import('../../src/main/audio/chunk');
    const sr = 16000;
    const speech = (sec: number) => Int16Array.from({ length: Math.round(sec * sr) }, (_, i) => Math.round(6000 * Math.sin(i / 4)));
    const pause = (sec: number) => new Int16Array(Math.round(sec * sr));
    const parts = [speech(2), pause(0.5), speech(2.5), pause(0.6), speech(1.5)];
    const audio = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { audio.set(p, o); o += p.length; }
    const pieces = splitIntoPhrases(audio);
    expect(pieces).toHaveLength(3);
    expect(pieces.reduce((n, p) => n + p.length, 0)).toBe(audio.length);
    expect(splitIntoPhrases(speech(3))).toHaveLength(1);
  });
});
