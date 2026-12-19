/** PCM helpers. Audio is mono, 16-bit signed little-endian at 16 kHz (what whisper.cpp expects). */

export const SAMPLE_RATE = 16_000;

export function encodeWav(samples: Int16Array, sampleRate = SAMPLE_RATE): Buffer {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  Buffer.from(samples.buffer, samples.byteOffset, dataBytes).copy(buf, 44);
  return buf;
}

/** Decode a PCM16 mono WAV (as produced by encodeWav or `say --data-format=LEI16@16000`). */
export function decodeWav(buf: Buffer): { samples: Int16Array; sampleRate: number } {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Not a WAV file');
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bits = 0;
  let format = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      format = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
    } else if (id === 'data') {
      const end = Math.min(body + size, buf.length);
      if (format === 3 && bits === 32 && channels === 1) {
        // IEEE float mono → Int16
        const n = Math.floor((end - body) / 4);
        const out = new Int16Array(n);
        for (let i = 0; i < n; i++) {
          const v = Math.max(-1, Math.min(1, buf.readFloatLE(body + i * 4)));
          out[i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
        }
        return { samples: out, sampleRate };
      }
      if (bits !== 16 || channels !== 1) throw new Error(`Unsupported WAV format (${channels} ch, ${bits} bit)`);
      const copy = Buffer.from(buf.subarray(body, end));
      return { samples: new Int16Array(copy.buffer, copy.byteOffset, Math.floor(copy.length / 2)), sampleRate };
    }
    offset = body + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}

export function concatPcm(chunks: Int16Array[]): Int16Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Int16Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/** RMS level in dBFS (-Infinity for digital silence). */
export function rmsDb(samples: Int16Array): number {
  if (!samples.length) return -Infinity;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] / 32768;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / samples.length);
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

/**
 * Loudest 100 ms window in dBFS. Used to reject silent recordings: a quiet room has a low
 * peak window, while even soft speech produces at least one louder window.
 */
export function peakWindowDb(samples: Int16Array, sampleRate = SAMPLE_RATE, windowMs = 100): number {
  const win = Math.max(1, Math.floor((sampleRate * windowMs) / 1000));
  let best = -Infinity;
  for (let start = 0; start < samples.length; start += win) {
    const db = rmsDb(samples.subarray(start, Math.min(samples.length, start + win)));
    if (db > best) best = db;
  }
  return best;
}

export function durationMs(samples: Int16Array, sampleRate = SAMPLE_RATE): number {
  return (samples.length / sampleRate) * 1000;
}

export type SilenceVerdict = { ok: true } | { ok: false; reason: 'too-short' | 'silent'; detail: string };

export function checkSpeechPresence(samples: Int16Array, opts: { minDurationMs: number; silenceThresholdDb: number }): SilenceVerdict {
  const ms = durationMs(samples);
  if (ms < opts.minDurationMs) return { ok: false, reason: 'too-short', detail: `Recording was ${Math.round(ms)} ms (minimum ${opts.minDurationMs} ms).` };
  const peak = peakWindowDb(samples);
  if (peak < opts.silenceThresholdDb) {
    return { ok: false, reason: 'silent', detail: `No speech detected (loudest 100 ms window ${peak === -Infinity ? '-∞' : peak.toFixed(1)} dBFS, threshold ${opts.silenceThresholdDb} dBFS).` };
  }
  return { ok: true };
}
