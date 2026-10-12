import type { ProviderReadiness } from '../../shared/types';

export interface TranscribeOptions {
  /** ISO-639-1 code, or 'auto'. */
  language: string;
  /** Vocabulary / script hint given to the recognizer. Never contains instructions. */
  prompt: string;
  translateToEnglish: boolean;
  signal: AbortSignal;
  /** Beam search width for local recognition (1 = greedy, fastest). */
  beamSize?: number;
}

export interface Transcript {
  text: string;
  /** Language reported by the recognizer, when available. */
  language: string | null;
  /** Highest no-speech probability among segments, when available (whisper verbose_json). */
  noSpeechProb: number | null;
  provider: string;
  model: string;
}

export interface AsrProvider {
  readonly id: string;
  readonly label: string;
  readonly isCloud: boolean;
  readiness(): ProviderReadiness;
  /** Prepare (e.g. load model) ahead of the first request. Safe to call repeatedly. */
  warmUp(): Promise<void>;
  transcribe(wav: Buffer, opts: TranscribeOptions): Promise<Transcript>;
  dispose(): Promise<void>;
}

export class AsrError extends Error {
  constructor(
    message: string,
    readonly code: 'not-configured' | 'model-load' | 'timeout' | 'rate-limit' | 'auth' | 'network' | 'server' | 'cancelled' | 'bad-response',
    readonly retryable = false,
  ) {
    super(message);
  }
}

/**
 * Remove whisper non-speech annotations such as "[BLANK_AUDIO]", "[Music]", "(inaudible)", "*Painless Music*".
 * Whisper emits these (or hallucinated captions) for silence/noise; dictated speech never contains them.
 */
export function stripNonSpeechTags(text: string): string {
  return text
    .replace(/\[[^\]]{0,60}\]/g, ' ')
    .replace(/\*(?=\S)[^*\n]{1,60}(?<=\S)\*/g, ' ')
    .replace(/♪[^♪]*♪|♪/g, ' ')
    .replace(/\((?:music|Music|MUSIC|inaudible|silence|applause|laughs|laughter|noise|upbeat music|soft music)[^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
