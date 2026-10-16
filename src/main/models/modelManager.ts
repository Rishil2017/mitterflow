import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readSync, closeSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { DownloadProgress, ModelInfo } from '../../shared/types';

/** Hugging Face repo revision pinned so URLs and hashes stay reproducible. */
export const MODEL_REVISION = '5359861c739e955e79d9a303bcbc70fb988958b1';
const BASE = `https://huggingface.co/ggerganov/whisper.cpp/resolve/${MODEL_REVISION}`;

export type SpecialistLanguage = 'gu' | 'hi' | 'ta' | 'te' | 'kn';

interface CatalogEntry {
  id: string;
  label: string;
  file: string;
  sizeBytes: number;
  sha256: string;
  notes: string;
  recommended: boolean;
  /** false: not hosted in ggml form; built locally with scripts/convert-indic-model.sh. */
  downloadable?: boolean;
  /** Language this model is specialised for; used automatically when that language is selected. */
  language?: SpecialistLanguage;
}

/**
 * Multilingual whisper.cpp models only (English-only ".en" models cannot transcribe Hindi or Gujarati).
 * Sizes and SHA-256 values come from the Hugging Face LFS metadata at MODEL_REVISION.
 * Model weights: OpenAI Whisper, MIT license; ggml conversion by the whisper.cpp project.
 */
export const MODEL_CATALOG: CatalogEntry[] = [
  {
    id: 'large-v3-turbo-q5_0',
    label: 'Whisper large-v3-turbo (q5_0)',
    file: 'ggml-large-v3-turbo-q5_0.bin',
    sizeBytes: 574_041_195,
    sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
    notes: 'Recommended. Fast on Apple Silicon. Measured: English 5% WER, Hindi ~10% CER; Gujarati poor (~69% CER).',
    recommended: true,
  },
  {
    id: 'large-v3-turbo-q8_0',
    label: 'Whisper large-v3-turbo (q8_0)',
    file: 'ggml-large-v3-turbo-q8_0.bin',
    sizeBytes: 874_188_075,
    sha256: '317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1',
    notes: 'Larger quantization of the same model. Measured Gujarati ~59% CER.',
    recommended: false,
  },
  {
    id: 'large-v3-q5_0',
    label: 'Whisper large-v3 (q5_0)',
    file: 'ggml-large-v3-q5_0.bin',
    sizeBytes: 1_081_140_203,
    sha256: 'd75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1',
    notes: 'Full decoder. Best measured Gujarati (~50% CER, still poor) but slower than real time on an M4.',
    recommended: false,
  },
  {
    id: 'medium-q5_0',
    label: 'Whisper medium (q5_0)',
    file: 'ggml-medium-q5_0.bin',
    sizeBytes: 539_212_467,
    sha256: '19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f',
    notes: 'Older medium model; generally weaker than large-v3-turbo.',
    recommended: false,
  },
  {
    id: 'small-q5_1',
    label: 'Whisper small (q5_1)',
    file: 'ggml-small-q5_1.bin',
    sizeBytes: 190_085_487,
    sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
    notes: 'Small and fast for low-memory machines. Noticeably weaker for Hindi and Gujarati.',
    recommended: false,
  },
  {
    id: 'gujarati-medium-iitm-q5_0',
    label: 'Gujarati specialist (IIT Madras, medium q5_0)',
    file: 'ggml-gujarati-medium-iitm-q5_0.bin',
    sizeBytes: 539_212_467,
    sha256: '0d539e6d025489e1412453f28852b46d806682b11afcefbee9e5aa1010375f5c',
    notes: 'Whisper medium fine-tuned for Gujarati by IIT Madras SPRING Lab (vasista22/whisper-gujarati-medium, Apache-2.0), converted to ggml. Measured Gujarati CER 24% vs 69% for the default model; slower (~0.7× real time). Used automatically when Language is Gujarati.',
    recommended: false,
    downloadable: false,
    language: 'gu',
  },
  {
    id: 'hindi-medium-iitm-q5_0',
    label: 'Hindi specialist (IIT Madras, medium q5_0)',
    file: 'ggml-hindi-medium-iitm-q5_0.bin',
    sizeBytes: 539_212_467,
    sha256: 'edae1ef674e65459f525acaee536d4c120fdd15b351d2913457a001ae8b669ba',
    notes: 'Whisper medium fine-tuned for Hindi by IIT Madras SPRING Lab (vasista22/whisper-hindi-medium, Apache-2.0), converted to ggml. Measured Hindi CER 3.7% vs 9.9% for the default model, with far fewer spelling errors; it writes no commas. Used when Language is Hindi with Devanagari script.',
    recommended: false,
    downloadable: false,
    language: 'hi',
  },
  {
    id: 'tamil-medium-iitm-q5_0',
    label: 'Tamil specialist (IIT Madras, medium q5_0)',
    file: 'ggml-tamil-medium-iitm-q5_0.bin',
    sizeBytes: 539_212_467,
    sha256: '7923a9fef28e7af3880710850ef096b18cd410fd939a7506b83413e91d008ff0',
    notes: 'Whisper medium fine-tuned for Tamil by IIT Madras SPRING Lab (vasista22/whisper-tamil-medium, Apache-2.0). Measured Tamil CER 18% vs 25% for the default model. Used automatically when Language is Tamil.',
    recommended: false,
    downloadable: false,
    language: 'ta',
  },
  {
    id: 'telugu-medium-iitm-q5_0',
    label: 'Telugu specialist (IIT Madras, medium q5_0)',
    file: 'ggml-telugu-medium-iitm-q5_0.bin',
    sizeBytes: 539_212_467,
    sha256: 'cf9984a4bc56ea32ac044963196847cea436369e692a865c9f4c9a4be4429dd4',
    notes: 'Whisper medium fine-tuned for Telugu by IIT Madras SPRING Lab (vasista22/whisper-telugu-medium, Apache-2.0). Measured Telugu CER 5.9% vs 98% for the default model. Used automatically when Language is Telugu.',
    recommended: false,
    downloadable: false,
    language: 'te',
  },
  {
    id: 'kannada-medium-iitm-q5_0',
    label: 'Kannada specialist (IIT Madras, medium q5_0)',
    file: 'ggml-kannada-medium-iitm-q5_0.bin',
    sizeBytes: 539_212_467,
    sha256: '21df11d1f266a3f52ffbb5c240ded83b9148809c33e61bb09860afeef4d9d7ab',
    notes: 'Whisper medium fine-tuned for Kannada by IIT Madras SPRING Lab (vasista22/whisper-kannada-medium, Apache-2.0). Measured Kannada CER 4.7% vs 37% for the default model. Used automatically when Language is Kannada.',
    recommended: false,
    downloadable: false,
    language: 'kn',
  },
  {
    id: 'base-q5_1',
    label: 'Whisper base (q5_1)',
    file: 'ggml-base-q5_1.bin',
    sizeBytes: 59_707_625,
    sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
    notes: 'Tiny download for testing the pipeline. Not recommended for Hindi/Gujarati.',
    recommended: false,
  },
];

export function modelUrl(file: string): string {
  return `${BASE}/${file}`;
}

/** whisper.cpp ggml model files start with the magic 0x67676d6c ("lmgg" little-endian). */
export function looksLikeGgmlModel(path: string): boolean {
  try {
    const fd = openSync(path, 'r');
    const buf = Buffer.alloc(4);
    readSync(fd, buf, 0, 4, 0);
    closeSync(fd);
    return buf.readUInt32LE(0) === 0x67676d6c;
  } catch {
    return false;
  }
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    createReadStream(path).on('data', (d) => hash.update(d)).on('end', resolve).on('error', reject);
  });
  return hash.digest('hex');
}

export class ModelManager {
  private downloads = new Map<string, AbortController>();
  /** Model ids whose file hash matched the catalog during this run. */
  private verified = new Set<string>();

  constructor(
    readonly dir: string,
    private readonly onProgress: (p: DownloadProgress) => void,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  entry(id: string): CatalogEntry | undefined {
    return MODEL_CATALOG.find((m) => m.id === id);
  }

  pathFor(id: string): string | null {
    const e = this.entry(id);
    return e ? join(this.dir, e.file) : null;
  }

  isInstalled(id: string): boolean {
    const e = this.entry(id);
    if (!e) return false;
    const p = join(this.dir, e.file);
    return existsSync(p) && statSync(p).size === e.sizeBytes;
  }

  list(): ModelInfo[] {
    return MODEL_CATALOG.map((e) => ({
      id: e.id,
      label: e.label,
      file: e.file,
      sizeBytes: e.sizeBytes,
      sha256: e.sha256,
      url: modelUrl(e.file),
      notes: e.notes,
      recommended: e.recommended,
      downloadable: e.downloadable !== false,
      language: e.language ?? null,
      installed: this.isInstalled(e.id),
      verified: this.verified.has(e.id) ? true : null,
    }));
  }

  isDownloading(id: string): boolean {
    return this.downloads.has(id);
  }

  cancel(id: string): void {
    this.downloads.get(id)?.abort();
  }

  async verify(id: string): Promise<boolean> {
    const e = this.entry(id);
    if (!e || !this.isInstalled(id)) return false;
    const ok = (await sha256File(join(this.dir, e.file))) === e.sha256;
    if (ok) this.verified.add(id);
    else this.verified.delete(id);
    return ok;
  }

  delete(id: string): void {
    const e = this.entry(id);
    if (!e) return;
    for (const p of [join(this.dir, e.file), join(this.dir, e.file + '.part')]) if (existsSync(p)) unlinkSync(p);
    this.verified.delete(id);
  }

  /**
   * Download with progress, resume of a previous partial file (HTTP Range), SHA-256 verification,
   * and atomic rename. A hash mismatch deletes the file and reports an error.
   */
  async download(id: string): Promise<void> {
    const e = this.entry(id);
    if (!e) throw new Error(`Unknown model ${id}`);
    if (e.downloadable === false) throw new Error('This model is not hosted for download. Build it with scripts/convert-indic-model.sh (see README).');
    if (this.downloads.has(id)) return;
    const controller = new AbortController();
    this.downloads.set(id, controller);
    const finalPath = join(this.dir, e.file);
    const partPath = finalPath + '.part';
    const report = (p: Partial<DownloadProgress> & Pick<DownloadProgress, 'state'>) =>
      this.onProgress({ modelId: id, receivedBytes: 0, totalBytes: e.sizeBytes, error: null, ...p });
    try {
      let start = existsSync(partPath) ? statSync(partPath).size : 0;
      if (start >= e.sizeBytes) {
        unlinkSync(partPath);
        start = 0;
      }
      const hash = createHash('sha256');
      if (start > 0) {
        await new Promise<void>((resolve, reject) => {
          createReadStream(partPath).on('data', (d) => hash.update(d)).on('end', resolve).on('error', reject);
        });
      }
      const res = await this.fetchImpl(modelUrl(e.file), {
        headers: start > 0 ? { Range: `bytes=${start}-` } : {},
        signal: controller.signal,
        redirect: 'follow',
      });
      if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
      if (start > 0 && res.status !== 206) {
        // Server ignored the range request: start over.
        start = 0;
        hash.destroy?.();
        return await this.restart(id);
      }
      const out = createWriteStream(partPath, { flags: start > 0 ? 'a' : 'w' });
      let received = start;
      let lastReport = 0;
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          hash.update(value);
          received += value.length;
          if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
          if (Date.now() - lastReport > 200) {
            lastReport = Date.now();
            report({ state: 'downloading', receivedBytes: received });
          }
        }
      } finally {
        await new Promise<void>((r) => out.end(() => r()));
      }
      report({ state: 'verifying', receivedBytes: received });
      const digest = hash.digest('hex');
      if (received !== e.sizeBytes || digest !== e.sha256) {
        unlinkSync(partPath);
        throw new Error(`Downloaded file failed verification (size ${received}/${e.sizeBytes}, sha256 ${digest.slice(0, 12)}…). It was deleted; try again.`);
      }
      renameSync(partPath, finalPath);
      this.verified.add(id);
      report({ state: 'done', receivedBytes: received });
    } catch (err) {
      if (controller.signal.aborted) report({ state: 'cancelled', error: 'Download cancelled. The partial file is kept so the download can resume.' });
      else report({ state: 'error', error: (err as Error).message });
      throw err;
    } finally {
      this.downloads.delete(id);
    }
  }

  private async restart(id: string): Promise<void> {
    const e = this.entry(id)!;
    const partPath = join(this.dir, e.file + '.part');
    if (existsSync(partPath)) unlinkSync(partPath);
    this.downloads.delete(id);
    return this.download(id);
  }
}
