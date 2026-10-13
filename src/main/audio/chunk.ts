import { SAMPLE_RATE, rmsDb } from './wav';

/**
 * Split long recordings into pieces of at most `maxSec`, cutting at the quietest 100 ms window found
 * between `minSec` and `maxSec` into each piece. Whisper writes at most 448 tokens per 30 s window, and
 * scripts such as Gujarati need several tokens per letter, so long utterances otherwise get truncated.
 */
export function splitAtPauses(samples: Int16Array, opts: { maxSec?: number; minSec?: number; sampleRate?: number } = {}): Int16Array[] {
  const sr = opts.sampleRate ?? SAMPLE_RATE;
  const maxLen = Math.floor((opts.maxSec ?? 12) * sr);
  const minLen = Math.floor((opts.minSec ?? 5) * sr);
  const win = Math.floor(sr / 10);
  if (samples.length <= maxLen) return [samples];
  const pieces: Int16Array[] = [];
  let start = 0;
  while (samples.length - start > maxLen) {
    let bestCut = start + maxLen;
    let bestDb = Infinity;
    for (let pos = start + minLen; pos + win <= start + maxLen; pos += Math.floor(win / 2)) {
      const db = rmsDb(samples.subarray(pos, pos + win));
      if (db < bestDb) {
        bestDb = db;
        bestCut = pos + Math.floor(win / 2);
      }
    }
    pieces.push(samples.subarray(start, bestCut));
    start = bestCut;
  }
  pieces.push(samples.subarray(start));
  return pieces;
}

/**
 * Split speech into phrases at pauses (≥ `minPauseMs` of audio well below the speech level). Used for
 * models fine-tuned without timestamps: they stop at the first pause, dropping the rest of the window.
 * Pieces shorter than `minSec` are merged into a neighbour; pieces longer than `maxSec` are split further.
 */
export function splitIntoPhrases(samples: Int16Array, opts: { minPauseMs?: number; minSec?: number; maxSec?: number; sampleRate?: number } = {}): Int16Array[] {
  const sr = opts.sampleRate ?? SAMPLE_RATE;
  const frame = Math.floor(sr / 50); // 20 ms frames
  const minPauseFrames = Math.ceil((opts.minPauseMs ?? 300) / 20);
  const minLen = Math.floor((opts.minSec ?? 1.2) * sr);
  const dbs: number[] = [];
  for (let i = 0; i + frame <= samples.length; i += frame) dbs.push(rmsDb(samples.subarray(i, i + frame)));
  if (!dbs.length) return [samples];
  const sorted = dbs.filter(Number.isFinite).sort((a, b) => b - a);
  const speechLevel = sorted.length ? sorted[Math.floor(sorted.length * 0.1)] : -Infinity; // 90th percentile
  const silenceDb = Math.max(-60, speechLevel - 25);
  const cuts: number[] = [];
  let run = 0;
  for (let f = 0; f < dbs.length; f++) {
    if (dbs[f] < silenceDb) run++;
    else {
      if (run >= minPauseFrames) cuts.push((f - Math.floor(run / 2)) * frame); // middle of the pause
      run = 0;
    }
  }
  const pieces: Int16Array[] = [];
  let start = 0;
  for (const cut of cuts) {
    if (cut - start < minLen) continue; // too short: keep it with the next phrase
    pieces.push(samples.subarray(start, cut));
    start = cut;
  }
  const tail = samples.subarray(start);
  if (pieces.length && tail.length < minLen) {
    const last = pieces.pop()!;
    pieces.push(samples.subarray(start - last.length, samples.length));
  } else pieces.push(tail);
  return pieces.flatMap((p) => splitAtPauses(p, { maxSec: opts.maxSec ?? 12, sampleRate: sr }));
}
