import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { DictionaryEntry, HistoryEntry, Snippet, StageTimings } from '../../shared/types';

/**
 * Local storage: a plain (unencrypted) SQLite file in the user's app-data folder.
 * Ordered, append-only migrations; `user_version` records the applied schema version.
 */
export const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE history (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        raw_text TEXT NOT NULL,
        final_text TEXT NOT NULL,
        language TEXT,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        cleanup TEXT NOT NULL,
        target_app TEXT,
        insert_outcome TEXT NOT NULL,
        audio_duration_ms INTEGER NOT NULL,
        timings_json TEXT NOT NULL,
        audio_path TEXT
      );
      CREATE INDEX history_created_at ON history(created_at DESC);
      CREATE TABLE dictionary (
        id TEXT PRIMARY KEY,
        phrase TEXT NOT NULL,
        replacement TEXT NOT NULL,
        case_sensitive INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX dictionary_phrase ON dictionary(lower(phrase));
      CREATE TABLE snippets (
        id TEXT PRIMARY KEY,
        trigger TEXT NOT NULL,
        expansion TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `,
  },
];

export const DictionaryImportSchema = z
  .array(
    z.object({
      phrase: z.string().trim().min(1).max(200),
      replacement: z.string().max(200).default(''),
      caseSensitive: z.boolean().default(false),
    }),
  )
  .max(5000);

type Row = Record<string, unknown>;

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2000;');
    this.migrate();
  }

  get schemaVersion(): number {
    const row = this.db.prepare('PRAGMA user_version').get() as Row;
    return Number(row.user_version ?? 0);
  }

  migrate(): void {
    const current = this.schemaVersion;
    for (const m of MIGRATIONS) {
      if (m.version <= current) continue;
      this.db.exec('BEGIN');
      try {
        this.db.exec(m.sql);
        this.db.exec(`PRAGMA user_version = ${m.version}`);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  close(): void {
    this.db.close();
  }

  // ---- settings (stored as one JSON document) ----

  getSettingsJson(): unknown {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get('settings') as Row | undefined;
    if (!row) return {};
    try {
      return JSON.parse(String(row.value));
    } catch {
      return {};
    }
  }

  saveSettingsJson(value: unknown): void {
    this.db
      .prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run('settings', JSON.stringify(value));
  }

  // ---- history ----

  addHistory(entry: Omit<HistoryEntry, 'id' | 'hasAudio'> & { audioPath: string | null }): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO history (id, created_at, raw_text, final_text, language, provider, model, cleanup, target_app,
          insert_outcome, audio_duration_ms, timings_json, audio_path) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        entry.createdAt,
        entry.rawText,
        entry.finalText,
        entry.language,
        entry.provider,
        entry.model,
        entry.cleanup,
        entry.targetApp,
        entry.insertOutcome,
        Math.round(entry.audioDurationMs),
        JSON.stringify(entry.timings),
        entry.audioPath,
      );
    return id;
  }

  listHistory(query: { search?: string; limit?: number; offset?: number } = {}): { entries: HistoryEntry[]; total: number } {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 500);
    const offset = Math.max(query.offset ?? 0, 0);
    const search = query.search?.trim();
    const where = search ? `WHERE raw_text LIKE ? ESCAPE '\\' OR final_text LIKE ? ESCAPE '\\'` : '';
    const like = search ? `%${search.replace(/[\\%_]/g, (c) => '\\' + c)}%` : null;
    const params = like ? [like, like] : [];
    const total = Number((this.db.prepare(`SELECT count(*) AS n FROM history ${where}`).get(...params) as Row).n);
    const rows = this.db
      .prepare(`SELECT * FROM history ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Row[];
    return { entries: rows.map(toHistoryEntry), total };
  }

  getHistory(id: string): (HistoryEntry & { audioPath: string | null }) | null {
    const row = this.db.prepare('SELECT * FROM history WHERE id = ?').get(id) as Row | undefined;
    return row ? { ...toHistoryEntry(row), audioPath: (row.audio_path as string) ?? null } : null;
  }

  /** Returns audio paths of deleted rows so the caller can remove the files. */
  deleteHistory(id: string): string[] {
    const row = this.db.prepare('SELECT audio_path FROM history WHERE id = ?').get(id) as Row | undefined;
    this.db.prepare('DELETE FROM history WHERE id = ?').run(id);
    return row?.audio_path ? [String(row.audio_path)] : [];
  }

  deleteAllHistory(): string[] {
    const rows = this.db.prepare('SELECT audio_path FROM history WHERE audio_path IS NOT NULL').all() as Row[];
    this.db.exec('DELETE FROM history');
    return rows.map((r) => String(r.audio_path));
  }

  pruneHistory(retentionDays: number, now = new Date()): string[] {
    if (retentionDays <= 0) return [];
    const cutoff = new Date(now.getTime() - retentionDays * 86_400_000).toISOString();
    const rows = this.db.prepare('SELECT audio_path FROM history WHERE created_at < ? AND audio_path IS NOT NULL').all(cutoff) as Row[];
    this.db.prepare('DELETE FROM history WHERE created_at < ?').run(cutoff);
    return rows.map((r) => String(r.audio_path));
  }

  clearAudioPaths(): string[] {
    const rows = this.db.prepare('SELECT audio_path FROM history WHERE audio_path IS NOT NULL').all() as Row[];
    this.db.exec('UPDATE history SET audio_path = NULL');
    return rows.map((r) => String(r.audio_path));
  }

  allAudioPaths(): Set<string> {
    const rows = this.db.prepare('SELECT audio_path FROM history WHERE audio_path IS NOT NULL').all() as Row[];
    return new Set(rows.map((r) => String(r.audio_path)));
  }

  // ---- dictionary ----

  listDictionary(): DictionaryEntry[] {
    const rows = this.db.prepare('SELECT * FROM dictionary ORDER BY lower(phrase)').all() as Row[];
    return rows.map((r) => ({
      id: String(r.id),
      phrase: String(r.phrase),
      replacement: String(r.replacement),
      caseSensitive: Number(r.case_sensitive) === 1,
      createdAt: String(r.created_at),
    }));
  }

  upsertDictionary(input: { id?: string; phrase: string; replacement: string; caseSensitive: boolean }): DictionaryEntry {
    const phrase = input.phrase.trim();
    const replacement = input.replacement.trim();
    if (!phrase) throw new Error('Phrase is required.');
    const clash = this.db.prepare('SELECT id FROM dictionary WHERE lower(phrase) = lower(?)').get(phrase) as Row | undefined;
    if (clash && clash.id !== input.id) throw new Error(`"${phrase}" is already in the dictionary.`);
    const id = input.id ?? randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO dictionary (id, phrase, replacement, case_sensitive, created_at) VALUES (?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET phrase = excluded.phrase, replacement = excluded.replacement, case_sensitive = excluded.case_sensitive`,
      )
      .run(id, phrase, replacement, input.caseSensitive ? 1 : 0, createdAt);
    return this.listDictionary().find((d) => d.id === id)!;
  }

  deleteDictionary(id: string): void {
    this.db.prepare('DELETE FROM dictionary WHERE id = ?').run(id);
  }

  exportDictionary(): string {
    return JSON.stringify(
      this.listDictionary().map(({ phrase, replacement, caseSensitive }) => ({ phrase, replacement, caseSensitive })),
      null,
      2,
    );
  }

  /** Imports entries; existing phrases are updated, new ones added. Invalid files are rejected as a whole. */
  importDictionary(json: string): { added: number; updated: number } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new Error('File is not valid JSON.');
    }
    const result = DictionaryImportSchema.safeParse(parsed);
    if (!result.success) throw new Error('Expected a JSON array of {"phrase","replacement","caseSensitive"} objects.');
    let added = 0;
    let updated = 0;
    this.db.exec('BEGIN');
    try {
      for (const item of result.data) {
        const existing = this.db.prepare('SELECT id FROM dictionary WHERE lower(phrase) = lower(?)').get(item.phrase) as Row | undefined;
        this.upsertDictionary({ id: existing ? String(existing.id) : undefined, ...item });
        existing ? updated++ : added++;
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return { added, updated };
  }

  // ---- snippets ----

  listSnippets(): Snippet[] {
    const rows = this.db.prepare('SELECT * FROM snippets ORDER BY lower(trigger)').all() as Row[];
    return rows.map((r) => ({ id: String(r.id), trigger: String(r.trigger), expansion: String(r.expansion), createdAt: String(r.created_at) }));
  }

  upsertSnippet(input: { id?: string; trigger: string; expansion: string }): Snippet {
    const id = input.id ?? randomUUID();
    this.db
      .prepare(
        `INSERT INTO snippets (id, trigger, expansion, created_at) VALUES (?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET trigger = excluded.trigger, expansion = excluded.expansion`,
      )
      .run(id, input.trigger.trim(), input.expansion, new Date().toISOString());
    return this.listSnippets().find((s) => s.id === id)!;
  }

  deleteSnippet(id: string): void {
    this.db.prepare('DELETE FROM snippets WHERE id = ?').run(id);
  }
}

function toHistoryEntry(r: Row): HistoryEntry {
  let timings: StageTimings;
  try {
    timings = JSON.parse(String(r.timings_json));
  } catch {
    timings = { recordingMs: null, captureFinalizeMs: null, asrMs: null, formattingMs: null, insertionMs: null, stopToDoneMs: null };
  }
  return {
    id: String(r.id),
    createdAt: String(r.created_at),
    rawText: String(r.raw_text),
    finalText: String(r.final_text),
    language: (r.language as string) ?? null,
    provider: String(r.provider),
    model: String(r.model),
    cleanup: String(r.cleanup),
    targetApp: (r.target_app as string) ?? null,
    insertOutcome: String(r.insert_outcome),
    audioDurationMs: Number(r.audio_duration_ms),
    timings,
    hasAudio: !!r.audio_path,
  };
}
