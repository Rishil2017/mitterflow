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
