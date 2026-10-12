import { safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync, unlinkSync, chmodSync } from 'node:fs';

export type CredentialName = 'asr-cloud' | 'llm';

/**
 * API keys are encrypted with Electron safeStorage, whose key is held by the OS credential
 * store (macOS Keychain; DPAPI on Windows). Only ciphertext touches disk. Keys are never
 * logged, sent to the renderer, or included in exports.
 */
export class CredentialStore {
  private cache = new Map<CredentialName, string | null>();

  constructor(private readonly filePath: string) {}

  available(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  private readAll(): Record<string, string> {
    if (!existsSync(this.filePath)) return {};
    try {
      return JSON.parse(readFileSync(this.filePath, 'utf8')) as Record<string, string>;
    } catch {
      return {};
    }
  }

  private writeAll(data: Record<string, string>): void {
    if (Object.keys(data).length === 0) {
      if (existsSync(this.filePath)) unlinkSync(this.filePath);
      return;
    }
    writeFileSync(this.filePath, JSON.stringify(data), { mode: 0o600 });
    chmodSync(this.filePath, 0o600);
  }

  get(name: CredentialName): string | null {
    if (this.cache.has(name)) return this.cache.get(name) ?? null;
    const enc = this.readAll()[name];
    let value: string | null = null;
    if (enc && this.available()) {
      try {
        value = safeStorage.decryptString(Buffer.from(enc, 'base64'));
      } catch {
        value = null;
      }
    }
    this.cache.set(name, value);
    return value;
  }

  /**
   * Whether a key is stored, without decrypting it. Decrypting touches the Keychain, which can show a
   * system prompt and block the main thread, so status checks must never do it.
   */
  has(name: CredentialName): boolean {
    if (this.cache.has(name)) return !!this.cache.get(name);
    return !!this.readAll()[name];
  }

  set(name: CredentialName, value: string): void {
    const trimmed = value.trim();
    if (!trimmed) throw new Error('Key is empty.');
    if (!this.available()) throw new Error('The OS credential store is not available, so the key cannot be stored securely.');
    const all = this.readAll();
    all[name] = safeStorage.encryptString(trimmed).toString('base64');
    this.writeAll(all);
    this.cache.set(name, trimmed);
  }

  clear(name: CredentialName): void {
    const all = this.readAll();
    delete all[name];
    this.writeAll(all);
    this.cache.set(name, null);
  }
}
