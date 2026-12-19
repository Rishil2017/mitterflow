import { useCallback, useEffect, useState } from 'react';
import type { Snippet } from '../../../shared/types';
import { call, onEvent } from '../api';
import { errorText, useApp } from '../context';

const EMPTY = { trigger: '', expansion: '' };

export function SnippetsPage() {
  const { toast, settings } = useApp();
  const [items, setItems] = useState<Snippet[]>([]);
  const [form, setForm] = useState<{ id?: string; trigger: string; expansion: string }>(EMPTY);

  const load = useCallback(async () => setItems(await call<Snippet[]>('snippets.list')), []);
  useEffect(() => {
    void load();
    return onEvent((e) => e.type === 'snippets-changed' && void load());
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await call('snippets.upsert', form);
      setForm(EMPTY);
      toast({ kind: 'info', text: form.id ? 'Snippet updated' : 'Snippet added' });
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    }
  };

  return (
    <div className="page">
      <div>
        <h1>Snippets</h1>
        <p className="sub">Say the trigger phrase and Mitterflow inserts the exact text. Triggers match whole words, ignoring case and punctuation; if your whole dictation is the trigger, only the expansion is inserted.</p>
      </div>
      {settings.output.mode === 'raw' && <div className="notice warn">Output mode is Raw, so snippets are not expanded. Switch to Clean in Settings to use them.</div>}

      <form className="card stack" onSubmit={save}>
        <label className="field">
          Trigger phrase
          <span className="hint">At least two words (or six characters) so it doesn’t fire by accident.</span>
          <input type="text" required maxLength={100} value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })} placeholder="e.g. my office address" />
        </label>
        <label className="field">
          Expansion
          <textarea required rows={3} maxLength={10000} value={form.expansion} onChange={(e) => setForm({ ...form, expansion: e.target.value })} placeholder="Exact text to insert" />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {form.id && (
            <button type="button" className="btn" onClick={() => setForm(EMPTY)}>
              Cancel edit
            </button>
          )}
          <button type="submit" className="btn primary">
            {form.id ? 'Save' : 'Add snippet'}
          </button>
        </div>
      </form>

      <section className="card">
        {items.length === 0 ? (
          <div className="empty">No snippets yet.</div>
        ) : (
          items.map((s) => (
            <div key={s.id} className="list-item">
              <div className="row spread">
                <strong>“{s.trigger}”</strong>
                <div className="row">
                  <button className="btn small" onClick={() => setForm({ id: s.id, trigger: s.trigger, expansion: s.expansion })}>
                    Edit
                  </button>
                  <button className="btn small danger" onClick={() => void call('snippets.delete', { id: s.id })}>
                    Delete
                  </button>
                </div>
              </div>
              <div className="transcript" style={{ fontSize: 13.5 }}>
                {s.expansion}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
