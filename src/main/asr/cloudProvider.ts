import type { ProviderReadiness } from '../../shared/types';
import { AsrError, stripNonSpeechTags, type AsrProvider, type TranscribeOptions, type Transcript } from './types';

export interface CloudAsrOptions {
  presetLabel: string;
  baseUrl: string;
  model: string;
  timeoutSec: number;
  getApiKey: () => string | null;
  fetchImpl?: typeof fetch;
}

/**
 * Bring-your-own-key cloud recognition through an OpenAI-compatible `/audio/transcriptions`
 * endpoint (OpenAI, Groq, or a custom base URL). Only used when the user explicitly selects
 * cloud mode. Sends: the WAV recording, model, optional language and the dictionary hint.
 */
export class CloudAsrProvider implements AsrProvider {
  readonly id = 'cloud';
  readonly isCloud = true;

  constructor(private readonly opts: CloudAsrOptions) {}

  /** Status must not decrypt the key (Keychain access can prompt and block); presence is enough. */
  hasKey: () => boolean = () => true;

  get label(): string {
    return `Cloud · ${this.opts.presetLabel} · ${this.opts.model}`;
  }

  readiness(): ProviderReadiness {
    if (!this.hasKey()) return { state: 'not-configured', detail: 'No API key saved for cloud recognition' };
    return { state: 'ready', detail: `Audio is uploaded to ${new URL(this.opts.baseUrl).host}` };
  }

  async warmUp(): Promise<void> {}

  async transcribe(wav: Buffer, opts: TranscribeOptions): Promise<Transcript> {
    const key = this.opts.getApiKey();
    if (!key) throw new AsrError('Cloud recognition is selected but no API key is saved.', 'not-configured');
    const doFetch = this.opts.fetchImpl ?? fetch;
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'audio.wav');
    form.append('model', this.opts.model);
    form.append('response_format', 'json');
    form.append('temperature', '0');
    if (opts.language && opts.language !== 'auto') form.append('language', opts.language);
    if (opts.prompt) form.append('prompt', opts.prompt.slice(0, 800));
    const endpoint = opts.translateToEnglish ? 'audio/translations' : 'audio/transcriptions';
    const url = `${this.opts.baseUrl.replace(/\/+$/, '')}/${endpoint}`;
    const timeout = AbortSignal.timeout(this.opts.timeoutSec * 1000);
    const signal = AbortSignal.any([opts.signal, timeout]);
    let res: Response;
    try {
      res = await doFetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal });
    } catch (err) {
      if (opts.signal.aborted) throw new AsrError('Cancelled', 'cancelled');
      if (timeout.aborted) throw new AsrError(`Cloud recognition timed out after ${this.opts.timeoutSec} s.`, 'timeout', true);
      throw new AsrError(`Could not reach ${new URL(url).host}: ${(err as Error).message}`, 'network', true);
    }
    if (res.status === 401 || res.status === 403) throw new AsrError('The cloud provider rejected the API key.', 'auth');
    if (res.status === 429) {
      const retry = res.headers.get('retry-after');
      throw new AsrError(`Cloud rate limit reached${retry ? ` (retry after ${retry} s)` : ''}.`, 'rate-limit', true);
    }
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300).replace(/sk-[A-Za-z0-9_\-]+/g, '[redacted]');
      throw new AsrError(`Cloud recognition failed (${res.status}): ${body}`, 'server', res.status >= 500);
    }
    let data: { text?: unknown; language?: unknown };
    try {
      data = (await res.json()) as { text?: unknown; language?: unknown };
    } catch {
      throw new AsrError('Cloud provider returned an unreadable response.', 'bad-response');
    }
    if (typeof data.text !== 'string') throw new AsrError('Cloud provider response had no text.', 'bad-response');
    return {
      text: stripNonSpeechTags(data.text),
      language: typeof data.language === 'string' ? data.language : null,
      noSpeechProb: null,
      provider: `${this.opts.presetLabel} (cloud)`,
      model: this.opts.model,
    };
  }

  async dispose(): Promise<void> {}
}
