// Accuracy/latency evaluation of Mitterflow's local recognition path.
// Uses the same WhisperServerProvider and offline pipeline as the app. Writes tests/results/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { WhisperServerProvider } from '../src/main/asr/whisperServer';
import { runOfflinePipeline } from '../src/main/text/pipeline';
import { DEFAULT_SETTINGS } from '../src/shared/settings';
import { dominantScript } from '../src/main/text/unicode';

interface Item { set: string; kind: string; lang: string; path: string; expected: string }

const ROOT = join(process.cwd(), 'tests', 'fixtures', 'audio');
const MODEL = process.env.MODEL ?? join(homedir(), 'Library', 'Application Support', 'Mitterflow', 'models', 'ggml-large-v3-turbo-q5_0.bin');
const MODEL_LABEL = process.env.MODEL_LABEL ?? 'large-v3-turbo-q5_0';
const HINGLISH_HINT = 'Haan, main kal office aaunga. Meeting 10 baje hai, please report ready rakhna.';
const MIXED_HINT = 'कल की meeting 10 बजे है, please report ready रखना।';
const SETS = process.env.SETS?.split(',');
const BEAM = Number(process.env.BEAM ?? '1');
// Neutral, correctly spelled example sentences (not taken from any fixture) used as script/spelling hints.
const NATIVE_HINTS: Record<string, string> = { hi: 'नमस्ते, आप कैसे हैं? आज मौसम अच्छा है।', gu: 'નમસ્તે, તમે કેમ છો? આજે હવામાન સરસ છે.' };

export function normalize(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}।॥]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function edit<T>(a: T[], b: T[]): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export const wer = (ref: string, hyp: string) => { const r = normalize(ref).split(' ').filter(Boolean); return r.length ? edit(r, normalize(hyp).split(' ').filter(Boolean)) / r.length : 0; };
export const cer = (ref: string, hyp: string) => { const r = [...normalize(ref).replace(/ /g, '')]; return r.length ? edit(r, [...normalize(hyp).replace(/ /g, '')]) / r.length : 0; };

async function main() {
  const items: Item[] = (JSON.parse(readFileSync(join(ROOT, process.env.MANIFEST ?? 'manifest.json'), 'utf8')) as Item[]).filter((i) => !SETS || SETS.includes(i.set));
  const provider = new WhisperServerProvider({ binaryPath: join(process.cwd(), 'resources', 'bin', 'whisper-server'), modelPath: MODEL, modelLabel: MODEL_LABEL, threads: 4, log: () => {}, phraseSegmentation: !!process.env.PHRASES, fitAudioContext: !!process.env.FIT_CTX, noTemperatureFallback: !!process.env.NO_FALLBACK });
  const t0 = performance.now();
  await provider.warmUp();
  const loadMs = performance.now() - t0;
  // Conditions: explicit language and auto-detect; for mixed speech also the Roman-script hint.
  const conditions = (it: Item) => {
    const base = it.lang === 'mixed' ? [{ name: 'hi', language: 'hi', prompt: '' }] : [{ name: it.lang, language: it.lang, prompt: '' }];
    if (process.env.NATIVE_HINT && NATIVE_HINTS[it.lang]) base.push({ name: `${it.lang}+native-hint`, language: it.lang, prompt: NATIVE_HINTS[it.lang] });
    if (process.env.ONLY_EXPLICIT) return base;
    base.push({ name: 'auto', language: 'auto', prompt: '' });
    if (it.lang === 'mixed' || it.lang === 'hi') {
      base.push({ name: 'hi+roman-hint', language: 'hi', prompt: HINGLISH_HINT });
      base.push({ name: 'hi+mixed-hint', language: 'hi', prompt: MIXED_HINT });
    }
    return base;
  };
  const rows: Array<Record<string, unknown>> = [];
  for (const it of items) {
    const wav = readFileSync(join(ROOT, it.path));
    const audioSec = (wav.length - 44) / 32000;
    for (const c of conditions(it)) {
      const s = performance.now();
      const r = await provider.transcribe(wav, { language: c.language, prompt: c.prompt, translateToEnglish: false, signal: new AbortController().signal, beamSize: BEAM });
      const asrMs = performance.now() - s;
      const clean = runOfflinePipeline(r.text, DEFAULT_SETTINGS, [], []).text;
      rows.push({ set: it.set, kind: it.kind, lang: it.lang, condition: c.name, file: it.path, audioSec: +audioSec.toFixed(2), asrMs: Math.round(asrMs), rtf: +(asrMs / 1000 / audioSec).toFixed(3), detected: r.language, script: dominantScript(r.text), wer: +wer(it.expected, r.text).toFixed(3), cer: +cer(it.expected, r.text).toFixed(3), expected: it.expected, raw: r.text, clean });
      process.stdout.write('.');
    }
  }
  await provider.dispose();
  const groups = new Map<string, Array<Record<string, number | string>>>();
  for (const r of rows) {
    const k = `${r.set}|${r.condition}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r as Record<string, number | string>);
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const summary = [...groups.entries()].map(([k, g]) => {
    const [set, condition] = k.split('|');
    const scripts: Record<string, number> = {};
    const langs: Record<string, number> = {};
    for (const r of g) { scripts[String(r.script)] = (scripts[String(r.script)] ?? 0) + 1; langs[String(r.detected)] = (langs[String(r.detected)] ?? 0) + 1; }
    return { set, condition, n: g.length, kind: g[0].kind, meanWER: +mean(g.map((r) => Number(r.wer))).toFixed(3), meanCER: +mean(g.map((r) => Number(r.cer))).toFixed(3), medianAsrMs: median(g.map((r) => Number(r.asrMs))), meanRTF: +mean(g.map((r) => Number(r.rtf))).toFixed(3), meanAudioSec: +mean(g.map((r) => Number(r.audioSec))).toFixed(1), detected: langs, outputScript: scripts };
  });
  const out = join(process.cwd(), 'tests', 'results');
  mkdirSync(out, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const meta = { date: new Date().toISOString(), model: MODEL_LABEL, beam: BEAM, modelPath: MODEL, coldLoadMs: Math.round(loadMs), host: process.platform + '/' + process.arch, note: 'Warm latency: model loaded once before the first clip. WER/CER after lower-casing and removing punctuation; digits vs. spelled-out numbers are NOT normalized.' };
  writeFileSync(join(out, `asr-eval-${MODEL_LABEL}-${stamp}.json`), JSON.stringify({ meta, summary, rows }, null, 1));
  console.log('\n' + JSON.stringify(meta));
  console.table(summary.map(({ detected, outputScript, kind, ...rest }) => ({ ...rest, detected: JSON.stringify(detected), script: JSON.stringify(outputScript) })));
}

if (!existsSync(join(ROOT, 'manifest.json'))) {
  console.error('Run python3 -I scripts/fetch-eval-fixtures.py first');
  process.exit(1);
}
void main();
