import { useCallback, useEffect, useState } from 'react';
import type { HistoryEntry } from '../../../shared/types';
import { call, onEvent } from '../api';
import { errorText, formatMs, useApp } from '../context';

const PAGE = 50;

export function HistoryPage() {
  const { settings, toast, updateSettings } = useApp();
  const [search, setSearch] = useState('');
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await call<{ entries: HistoryEntry[]; total: number }>('history.list', { search: search || undefined, limit: PAGE, offset });
    setEntries(r.entries);
    setTotal(r.total);
  }, [search, offset]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => onEvent((e) => e.type === 'history-changed' && void load()), [load]);

  const act = async (label: string, fn: () => Promise<unknown>, success?: string) => {
    setBusy(label);
    try {
      await fn();
      if (success) toast({ kind: 'info', text: success });
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page">
      <div className="row spread">
        <div>
          <h1>History</h1>
          <p className="sub">
            Stored locally in a plain (unencrypted) SQLite file.{' '}
            {settings.history.retentionDays > 0 ? `Entries older than ${settings.history.retentionDays} days are deleted automatically.` : 'Entries are kept until you delete them.'}
          </p>
        </div>
        <div className="row">
          <button className="btn small" onClick={() => void act('export-json', () => call('history.export', { format: 'json' }))}>
            Export JSON
          </button>
          <button className="btn small" onClick={() => void act('export-csv', () => call('history.export', { format: 'csv' }))}>
            Export CSV
          </button>
          <button className="btn small danger" disabled={total === 0} onClick={() => void act('delete-all', () => call('history.deleteAll'))}>
            Delete all
          </button>
        </div>
      </div>

      {!settings.history.enabled && (
        <div className="notice warn row spread">
          <span>History is turned off — new dictations are not saved.</span>
          <button className="btn small" onClick={() => void updateSettings({ history: { enabled: true } })}>
            Turn on
          </button>
        </div>
      )}

      <input
        type="search"
        placeholder="Search transcripts…"
        aria-label="Search transcripts"
        value={search}
        onChange={(e) => {
          setOffset(0);
          setSearch(e.target.value);
        }}
      />

      <section className="card" aria-live="polite">
        {entries.length === 0 ? (
          <div className="empty">{search ? 'No transcripts match your search.' : 'No dictations saved yet.'}</div>
        ) : (
          entries.map((e) => (
            <article key={e.id} className="list-item">
              <div className="row spread">
                <span className="meta">
                  {new Date(e.createdAt).toLocaleString()} · {e.targetApp ?? 'no target'} · {e.language ?? '?'} · {(e.audioDurationMs / 1000).toFixed(1)} s
                </span>
                <div className="row">
                  <button className="btn small" onClick={() => void act(e.id, () => call('history.copy', { id: e.id, which: 'final' }), 'Copied')}>
                    Copy
                  </button>
                  <button
                    className="btn small"
                    disabled={!e.hasAudio || busy === `retry-${e.id}`}
                    title={e.hasAudio ? 'Transcribe the saved audio again with current settings' : 'No audio saved for this entry (audio retention is off by default)'}
                    onClick={() => void act(`retry-${e.id}`, () => call('history.retry', { id: e.id }), 'Retried — added as a new entry')}
                  >
                    {busy === `retry-${e.id}` ? 'Retrying…' : 'Retry'}
                  </button>
                  <button className="btn small danger" aria-label="Delete entry" onClick={() => void act(e.id, () => call('history.delete', { id: e.id }))}>
                    Delete
                  </button>
                </div>
              </div>
              <div className="transcript" style={{ fontSize: 14 }}>
                {e.finalText}
              </div>
              <details>
                <summary className="meta">Details</summary>
                <div className="stack" style={{ marginTop: 6 }}>
                  {e.rawText !== e.finalText && (
                    <div>
                      <div className="meta">Raw</div>
                      <div className="transcript" style={{ fontSize: 13 }}>
                        {e.rawText}
                      </div>
                    </div>
                  )}
                  <div className="meta">
                    {e.provider} · {e.model} · cleanup {e.cleanup} · {e.insertOutcome}
                  </div>
                  <div className="meta">
                    Recognition {formatMs(e.timings.asrMs)} · cleanup {formatMs(e.timings.formattingMs)} · insertion {formatMs(e.timings.insertionMs)} · stop→done {formatMs(e.timings.stopToDoneMs)}
                  </div>
                </div>
              </details>
            </article>
          ))
        )}
      </section>
      {total > PAGE && (
        <div className="row spread">
          <button className="btn small" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
            ← Newer
          </button>
          <span className="meta">
            {offset + 1}–{Math.min(offset + PAGE, total)} of {total}
          </span>
          <button className="btn small" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
            Older →
          </button>
        </div>
      )}
    </div>
  );
}
