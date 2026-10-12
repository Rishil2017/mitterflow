import { useCallback, useEffect, useState } from 'react';
import type { DictionaryEntry } from '../../../shared/types';
import { call, onEvent } from '../api';
import { errorText, useApp } from '../context';

const EMPTY = { phrase: '', replacement: '', caseSensitive: false };

export function DictionaryPage() {
  const { toast } = useApp();
  const [items, setItems] = useState<DictionaryEntry[]>([]);
  const [form, setForm] = useState<{ id?: string; phrase: string; replacement: string; caseSensitive: boolean }>(EMPTY);
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => setItems(await call<DictionaryEntry[]>('dictionary.list')), []);
  useEffect(() => {
    void load();
    return onEvent((e) => e.type === 'dictionary-changed' && void load());
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await call('dictionary.upsert', form);
      setForm(EMPTY);
      toast({ kind: 'info', text: form.id ? 'Updated' : 'Added' });
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    }
  };

  const imp = async () => {
    try {
      const r = await call<{ added: number; updated: number } | null>('dictionary.import');
      if (r) toast({ kind: 'info', text: `Imported: ${r.added} added, ${r.updated} updated` });
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    }
  };

  const shown = items.filter((i) => !filter || `${i.phrase} ${i.replacement}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="page">
      <div className="row spread">
        <div>
          <h1>Dictionary</h1>
          <p className="sub">Names, jargon and preferred spellings. Terms are given to the recognizer as hints, and replacements are applied to whole words only.</p>
        </div>
        <div className="row">
          <button className="btn small" onClick={() => void imp()}>
            Import JSON
          </button>
          <button className="btn small" disabled={!items.length} onClick={() => void call('dictionary.export').catch((err) => toast({ kind: 'error', text: errorText(err) }))}>
            Export JSON
          </button>
        </div>
      </div>

      <form className="card stack" onSubmit={save} aria-label={form.id ? 'Edit entry' : 'Add entry'}>
        <div className="grid2">
          <label className="field">
            Word or phrase
            <span className="hint">The term, or what the recognizer writes by mistake.</span>
            <input type="text" required maxLength={200} value={form.phrase} onChange={(e) => setForm({ ...form, phrase: e.target.value })} placeholder="e.g. mitter flow" />
          </label>
          <label className="field">
            Replace with (optional)
            <span className="hint">Leave empty to only use it as a recognition hint.</span>
            <input type="text" maxLength={200} value={form.replacement} onChange={(e) => setForm({ ...form, replacement: e.target.value })} placeholder="e.g. Mitterflow" />
          </label>
        </div>
        <div className="row spread">
          <label className="check">
            <input type="checkbox" checked={form.caseSensitive} onChange={(e) => setForm({ ...form, caseSensitive: e.target.checked })} />
            Match case exactly
          </label>
          <div className="row">
            {form.id && (
              <button type="button" className="btn" onClick={() => setForm(EMPTY)}>
                Cancel edit
              </button>
            )}
            <button type="submit" className="btn primary">
              {form.id ? 'Save' : 'Add'}
            </button>
          </div>
        </div>
      </form>

      <input type="search" placeholder="Filter…" aria-label="Filter dictionary" value={filter} onChange={(e) => setFilter(e.target.value)} />

      <section className="card">
        {shown.length === 0 ? (
          <div className="empty">{items.length ? 'No entries match.' : 'No dictionary entries yet. Add names and terms you use often.'}</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Phrase</th>
                <th>Written as</th>
                <th>Case</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id}>
                  <td>{i.phrase}</td>
                  <td>{i.replacement || <span className="meta">hint only</span>}</td>
                  <td className="meta">{i.caseSensitive ? 'exact' : 'any'}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button className="btn small" onClick={() => setForm({ id: i.id, phrase: i.phrase, replacement: i.replacement, caseSensitive: i.caseSensitive })}>
                      Edit
                    </button>{' '}
                    <button className="btn small danger" onClick={() => void call('dictionary.delete', { id: i.id })}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
