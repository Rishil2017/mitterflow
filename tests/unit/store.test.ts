import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MIGRATIONS, Store } from '../../src/main/store/db';
import { DEFAULT_SETTINGS, loadSettings, mergeSettings } from '../../src/shared/settings';

const timings = { recordingMs: 1000, captureFinalizeMs: 5, asrMs: 300, formattingMs: 2, insertionMs: 40, stopToDoneMs: 350 };
const dirs: string[] = [];
function tmpStore(): { store: Store; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'mitterflow-test-'));
  dirs.push(dir);
  const path = join(dir, 'db.sqlite');
  return { store: new Store(path), path };
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const entry = (text: string, createdAt = new Date().toISOString(), audioPath: string | null = null) => ({
  createdAt,
  rawText: text,
  finalText: text,
  language: 'en',
  provider: 'test',
  model: 'm',
  cleanup: 'offline',
  targetApp: 'TextEdit',
  insertOutcome: 'inserted',
  audioDurationMs: 1000,
  timings,
  audioPath,
});

describe('store migrations and persistence', () => {
  it('applies all migrations once and records user_version', () => {
    const { store, path } = tmpStore();
    expect(store.schemaVersion).toBe(MIGRATIONS.at(-1)!.version);
    store.close();
    const reopened = new Store(path); // re-running migrate on an up-to-date DB is a no-op
    expect(reopened.schemaVersion).toBe(MIGRATIONS.at(-1)!.version);
    reopened.close();
  });

  it('persists settings, history, dictionary and snippets across restarts', () => {
    const { store, path } = tmpStore();
    store.saveSettingsJson(mergeSettings(DEFAULT_SETTINGS, { asr: { language: 'gu' } }));
    store.addHistory(entry('hello world'));
    store.upsertDictionary({ phrase: 'mitter flow', replacement: 'Mitterflow', caseSensitive: false });
    store.upsertSnippet({ trigger: 'my address', expansion: '1 Main St' });
    store.close();
    const s2 = new Store(path);
    expect(loadSettings(s2.getSettingsJson()).asr.language).toBe('gu');
    expect(s2.listHistory().entries[0].finalText).toBe('hello world');
    expect(s2.listDictionary()[0].replacement).toBe('Mitterflow');
    expect(s2.listSnippets()[0].expansion).toBe('1 Main St');
    s2.close();
  });

  it('searches, deletes one and deletes all history', () => {
    const { store } = tmpStore();
    store.addHistory(entry('buy milk'));
    const id = store.addHistory(entry('call mom', undefined, '/tmp/a.wav'));
    store.addHistory(entry('100% done_ok'));
    expect(store.listHistory({ search: 'milk' }).total).toBe(1);
    expect(store.listHistory({ search: '%' }).total).toBe(1); // LIKE wildcards are escaped
    expect(store.listHistory({ search: '_' }).total).toBe(1);
    expect(store.deleteHistory(id)).toEqual(['/tmp/a.wav']);
    expect(store.listHistory().total).toBe(2);
    store.deleteAllHistory();
    expect(store.listHistory().total).toBe(0);
    store.close();
  });

  it('prunes history older than the retention window', () => {
    const { store } = tmpStore();
    const now = new Date('2026-10-12T00:00:00Z');
    store.addHistory(entry('old', '2026-09-01T00:00:00Z', '/tmp/old.wav'));
    store.addHistory(entry('new', '2026-10-11T00:00:00Z'));
    expect(store.pruneHistory(30, now)).toEqual(['/tmp/old.wav']);
    expect(store.listHistory().entries.map((e) => e.finalText)).toEqual(['new']);
    expect(store.pruneHistory(0, now)).toEqual([]); // 0 = keep forever
    store.close();
  });

  it('rejects duplicate dictionary phrases and imports/exports JSON', () => {
    const { store } = tmpStore();
    store.upsertDictionary({ phrase: 'Kubectl', replacement: 'kubectl', caseSensitive: false });
    expect(() => store.upsertDictionary({ phrase: 'kubectl', replacement: 'x', caseSensitive: false })).toThrow(/already/);
    const r = store.importDictionary(JSON.stringify([{ phrase: 'kubectl', replacement: 'kubectl' }, { phrase: 'gujarati', replacement: 'Gujarati' }]));
    expect(r).toEqual({ added: 1, updated: 1 });
    expect(JSON.parse(store.exportDictionary())).toHaveLength(2);
    expect(() => store.importDictionary('{"not":"an array"}')).toThrow();
    expect(() => store.importDictionary('nonsense')).toThrow(/JSON/);
    expect(store.listDictionary()).toHaveLength(2); // failed imports change nothing
    store.close();
  });
});

describe('settings', () => {
  it('drops unknown keys and rejects invalid values', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { evil: 1, asr: { language: 'gu' } });
    expect((s as unknown as Record<string, unknown>).evil).toBeUndefined();
    expect(() => mergeSettings(DEFAULT_SETTINGS, { asr: { language: 'klingon' } })).toThrow();
  });
  it('repairs only the invalid stored fields', () => {
    const s = loadSettings({ asr: { language: 'hi', threads: 999 }, history: { retentionDays: 7 } });
    expect(s.asr.language).toBe('hi');
    expect(s.asr.threads).toBe(DEFAULT_SETTINGS.asr.threads);
    expect(s.history.retentionDays).toBe(7);
  });
  it('defaults are privacy-preserving', () => {
    expect(DEFAULT_SETTINGS.asr.provider).toBe('local');
    expect(DEFAULT_SETTINGS.history.keepAudio).toBe(false);
    expect(DEFAULT_SETTINGS.asr.translateToEnglish).toBe(false);
    expect(DEFAULT_SETTINGS.output.llm.enabled).toBe(false);
  });
});

describe('languages', () => {
  it('accepts every Whisper language and rejects unknown codes', async () => {
    const { LANGUAGE_CODES, codeFromWhisperName } = await import('../../src/shared/languages');
    expect(LANGUAGE_CODES).toHaveLength(100);
    expect(mergeSettings(DEFAULT_SETTINGS, { asr: { language: 'ta' } }).asr.language).toBe('ta');
    expect(mergeSettings(DEFAULT_SETTINGS, { asr: { language: 'yue' } }).asr.language).toBe('yue');
    expect(() => mergeSettings(DEFAULT_SETTINGS, { asr: { language: 'xx' } })).toThrow();
    expect(codeFromWhisperName('marathi')).toBe('mr');
    expect(codeFromWhisperName('haitian creole')).toBe('ht');
  });
});
