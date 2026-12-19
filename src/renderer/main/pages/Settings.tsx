import { useEffect, useState } from 'react';
import { CLOUD_ASR_PRESETS, LLM_PRESETS } from '../../../shared/settings';
import { MEASURED_LANGUAGES, WHISPER_LANGUAGES } from '../../../shared/languages';

const INDIAN = new Set(['mr', 'bn', 'ta', 'te', 'kn', 'ml', 'pa', 'ur', 'ne', 'as', 'sd', 'si', 'sa']);
import { call } from '../api';
import { errorText, useApp } from '../context';
import { AcceleratorInput, HOLD_OPTIONS, holdOptionId } from '../components/ShortcutInputs';
import { MicPanel } from '../components/MicPanel';
import { ModelManagerPanel } from '../components/ModelManager';
import { PermissionWarnings } from '../components/PermissionWarnings';

interface CredStatus {
  available: boolean;
  asrCloud: boolean;
  llm: boolean;
}

function KeyField({ name, saved, label }: { name: 'asr-cloud' | 'llm'; saved: boolean; label: string }) {
  const { toast, refreshStatus } = useApp();
  const [value, setValue] = useState('');
  const save = async () => {
    try {
      await call('credentials.set', { name, value });
      setValue('');
      toast({ kind: 'info', text: 'Key saved in the system keychain-protected store' });
      refreshStatus();
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    }
  };
  return (
    <div className="stack" style={{ gap: 4 }}>
      <span style={{ fontWeight: 500 }}>{label}</span>
      {saved ? (
        <div className="row">
          <span className="badge ok">Key saved</span>
          <button className="btn small" onClick={() => void call('credentials.clear', { name }).then(refreshStatus)}>
            Remove key
          </button>
        </div>
      ) : (
        <div className="row">
          <input type="password" autoComplete="off" spellCheck={false} placeholder="Paste API key" value={value} onChange={(e) => setValue(e.target.value)} style={{ flex: 1 }} aria-label={label} />
          <button className="btn small primary" disabled={!value.trim()} onClick={() => void save()}>
            Save
          </button>
        </div>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { settings: s, updateSettings: up, status, navigate } = useApp();
  const [creds, setCreds] = useState<CredStatus | null>(null);
  useEffect(() => {
    void call<CredStatus>('credentials.status').then(setCreds);
  }, [status]);

  return (
    <div className="page">
      <h1>Settings</h1>

      <section className="card stack" aria-labelledby="s-short">
        <h2 id="s-short">Shortcuts</h2>
        <div className="grid2">
          <label className="field">
            Hold to talk
            <span className="hint">Hold the key, speak, release to insert. Uses a native key monitor that only reacts to this key.</span>
            <select
              value={holdOptionId(s.shortcuts.pushToTalk)}
              onChange={(e) => {
                const opt = HOLD_OPTIONS.find((o) => o.id === e.target.value);
                if (opt) void up({ shortcuts: { pushToTalk: opt.value } });
              }}
            >
              {HOLD_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            Start / stop (toggle)
            <span className="hint">Press once to start, again to stop. Esc cancels.</span>
            <AcceleratorInput label="Toggle shortcut" value={s.shortcuts.toggle} onChange={(v) => void up({ shortcuts: { toggle: v } })} />
          </div>
          <div className="field">
            Paste last transcript
            <span className="hint">Inserts the most recent transcript where your cursor is.</span>
            <AcceleratorInput label="Paste last shortcut" value={s.shortcuts.pasteLast} onChange={(v) => void up({ shortcuts: { pasteLast: v } })} />
          </div>
        </div>
        {s.shortcuts.pushToTalk?.modifiers.includes('fn') && <div className="notice warn">If macOS opens the emoji picker or system dictation when you press fn, set System Settings → Keyboard → “Press 🌐 key to” → “Do Nothing”.</div>}
        {status.shortcuts.errors.map((e) => (
          <div key={e} className="notice warn">
            {e}
          </div>
        ))}
      </section>

      <section className="card stack" aria-labelledby="s-mic">
        <h2 id="s-mic">Microphone</h2>
        <MicPanel />
        <div className="grid2">
          <label className="field">
            Silence threshold (dBFS)
            <span className="hint">Recordings whose loudest moment is below this are discarded as silence.</span>
            <input type="number" min={-90} max={-10} step={1} value={s.audio.silenceThresholdDb} onChange={(e) => void up({ audio: { silenceThresholdDb: Number(e.target.value) } })} />
          </label>
          <label className="field">
            Maximum recording (seconds)
            <input type="number" min={10} max={1800} value={s.audio.maxRecordingSec} onChange={(e) => void up({ audio: { maxRecordingSec: Number(e.target.value) } })} />
          </label>
        </div>
      </section>

      <section className="card stack" aria-labelledby="s-asr">
        <h2 id="s-asr">Speech recognition</h2>
        <div className="row" role="radiogroup" aria-label="Recognition mode">
          <label className="check">
            <input type="radio" name="asr" checked={s.asr.provider === 'local'} onChange={() => void up({ asr: { provider: 'local' } })} />
            <span>
              <strong>Local</strong> — whisper.cpp on this computer. Works offline; audio never leaves your Mac.
            </span>
          </label>
          <label className="check">
            <input type="radio" name="asr" checked={s.asr.provider === 'cloud'} onChange={() => void up({ asr: { provider: 'cloud' } })} />
            <span>
              <strong>Cloud (your API key)</strong> — each recording is uploaded to the provider you choose.
            </span>
          </label>
        </div>

        <div className="grid2">
          <label className="field">
            Language
            <select value={s.asr.language} onChange={(e) => void up({ asr: { language: e.target.value } })}>
              <option value="auto">Detect automatically</option>
              <optgroup label="Tested in Mitterflow">
                {WHISPER_LANGUAGES.filter((l) => MEASURED_LANGUAGES.has(l.code)).map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                    {['gu', 'hi'].includes(l.code) ? ' — specialist model' : ''}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Indian languages (not yet measured)">
                {WHISPER_LANGUAGES.filter((l) => !MEASURED_LANGUAGES.has(l.code) && INDIAN.has(l.code)).map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Other languages (quality varies)">
                {WHISPER_LANGUAGES.filter((l) => !MEASURED_LANGUAGES.has(l.code) && !INDIAN.has(l.code)).map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </optgroup>
            </select>
            <span className="hint">Choosing the language is faster and more accurate than detection. For Hindi-English mix, pick Hindi and a script below. ~100 languages are supported by the model; only the “Tested” ones were measured.</span>
          </label>
          <label className="field">
            Hindi output script
            <select value={s.asr.hindiScript} onChange={(e) => void up({ asr: { hindiScript: e.target.value } })}>
              <option value="devanagari">Devanagari only (हिन्दी)</option>
              <option value="mixed">Mixed: Hindi in Devanagari, English words in Latin</option>
              <option value="roman">Roman / Hinglish (all Latin, best effort)</option>
            </select>
            <span className="hint">A recognizer hint, not transliteration — results vary; see the test report.</span>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.asr.translateToEnglish} onChange={(e) => void up({ asr: { translateToEnglish: e.target.checked } })} />
          <span>
            Translate speech to English <span className="hint">(off by default — when off, Mitterflow never translates)</span>
          </span>
        </label>

        {s.asr.provider === 'local' ? (
          <>
            <h2 style={{ marginTop: 8 }}>Speech model</h2>
            <ModelManagerPanel />
            <label className="field" style={{ maxWidth: 220 }}>
              CPU threads
              <input type="number" min={1} max={32} value={s.asr.threads} onChange={(e) => void up({ asr: { threads: Number(e.target.value) } })} />
            </label>
          </>
        ) : (
          <div className="stack">
            <div className="notice warn">Cloud mode uploads each recording (WAV audio, your language choice and dictionary terms) to {new URL(s.asr.cloud.baseUrl).host}. Usage is billed by that provider to your account; local mode is free to run but cloud inference is not.</div>
            <div className="grid2">
              <label className="field">
                Provider
                <select
                  value={s.asr.cloud.preset}
                  onChange={(e) => {
                    const preset = e.target.value as keyof typeof CLOUD_ASR_PRESETS;
                    void up({ asr: { cloud: { preset, ...CLOUD_ASR_PRESETS[preset] } } });
                  }}
                >
                  <option value="openai">OpenAI</option>
                  <option value="groq">Groq</option>
                  <option value="custom">Custom (OpenAI-compatible)</option>
                </select>
              </label>
              <label className="field">
                Model
                <input type="text" value={s.asr.cloud.model} onChange={(e) => e.target.value && void up({ asr: { cloud: { model: e.target.value } } })} />
              </label>
              {s.asr.cloud.preset === 'custom' && (
                <label className="field">
                  Base URL
                  <input type="url" defaultValue={s.asr.cloud.baseUrl} onBlur={(e) => void up({ asr: { cloud: { baseUrl: e.target.value } } })} />
                </label>
              )}
              <label className="field">
                Timeout (seconds)
                <input type="number" min={5} max={300} value={s.asr.cloud.timeoutSec} onChange={(e) => void up({ asr: { cloud: { timeoutSec: Number(e.target.value) } } })} />
              </label>
            </div>
            {creds && <KeyField name="asr-cloud" saved={creds.asrCloud} label="API key for cloud recognition" />}
            {creds && !creds.available && <div className="notice danger">The system credential store is unavailable, so keys cannot be saved securely.</div>}
          </div>
        )}
      </section>

      <section className="card stack" aria-labelledby="s-out">
        <h2 id="s-out">Output</h2>
        <div className="row" role="radiogroup" aria-label="Output mode">
          <label className="check">
            <input type="radio" name="mode" checked={s.output.mode === 'clean'} onChange={() => void up({ output: { mode: 'clean' } })} />
            <span>
              <strong>Clean</strong> — punctuation, filler removal (“um”, “uh”), “scratch that”, numbered lists, dictionary spellings and snippets.
            </span>
          </label>
          <label className="check">
            <input type="radio" name="mode" checked={s.output.mode === 'raw'} onChange={() => void up({ output: { mode: 'raw' } })} />
            <span>
              <strong>Raw</strong> — exactly what the recognizer produced.
            </span>
          </label>
        </div>
        <div className="grid2">
          <label className="field">
            Style
            <select value={s.output.style} onChange={(e) => void up({ output: { style: e.target.value } })} disabled={s.output.mode === 'raw'}>
              <option value="none">As spoken</option>
              <option value="casual">Casual</option>
              <option value="formal">Formal</option>
            </select>
          </label>
          <div className="stack">
            <label className="check">
              <input type="checkbox" checked={s.output.technicalMode} onChange={(e) => void up({ output: { technicalMode: e.target.checked } })} />
              <span>
                Technical mode <span className="hint">— keeps identifiers, paths and code untouched; no lists or capitalization changes</span>
              </span>
            </label>
            <label className="check">
              <input type="checkbox" checked={s.output.spokenPunctuation} onChange={(e) => void up({ output: { spokenPunctuation: e.target.checked } })} />
              <span>
                Spoken punctuation <span className="hint">— “comma”, “period”, “new line” become symbols (English)</span>
              </span>
            </label>
          </div>
        </div>
        <details>
          <summary>
            <strong>Advanced cleanup with a language model</strong> {s.output.llm.enabled ? <span className="badge warn">On</span> : <span className="badge">Off</span>}
          </summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <p className="hint">Optional. Rewrites punctuation and disfluencies with a model you choose. Outputs that change numbers, drop negations, or read like an answer are rejected and the offline cleanup is used instead.</p>
            <label className="check">
              <input type="checkbox" checked={s.output.llm.enabled} onChange={(e) => void up({ output: { llm: { enabled: e.target.checked } } })} disabled={s.output.mode === 'raw'} />
              Use a language model for Clean mode
            </label>
            <div className="grid2">
              <label className="field">
                Provider
                <select
                  value={s.output.llm.provider}
                  onChange={(e) => {
                    const p = e.target.value as keyof typeof LLM_PRESETS;
                    void up({ output: { llm: { provider: p, ...LLM_PRESETS[p] } } });
                  }}
                >
                  <option value="ollama">Ollama (local, on this computer)</option>
                  <option value="openai">OpenAI (cloud — text is uploaded)</option>
                  <option value="groq">Groq (cloud — text is uploaded)</option>
                  <option value="custom">Custom OpenAI-compatible URL</option>
                </select>
              </label>
              <label className="field">
                Model
                <input type="text" value={s.output.llm.model} onChange={(e) => e.target.value && void up({ output: { llm: { model: e.target.value } } })} />
              </label>
              <label className="field">
                Base URL
                <input type="url" defaultValue={s.output.llm.baseUrl} key={s.output.llm.provider} onBlur={(e) => void up({ output: { llm: { baseUrl: e.target.value } } })} />
              </label>
            </div>
            {s.output.llm.provider !== 'ollama' && creds && <KeyField name="llm" saved={creds.llm} label="API key for cleanup provider" />}
          </div>
        </details>
      </section>

      <section className="card stack" aria-labelledby="s-ins">
        <h2 id="s-ins">Insertion</h2>
        <div className="row" role="radiogroup" aria-label="Insertion method">
          <label className="check">
            <input type="radio" name="ins" checked={s.insertion.method === 'paste'} onChange={() => void up({ insertion: { method: 'paste' } })} />
            <span>
              <strong>Paste into the field you started in</strong> — verified: if focus moved, the text is kept instead.
            </span>
          </label>
          <label className="check">
            <input type="radio" name="ins" checked={s.insertion.method === 'copy'} onChange={() => void up({ insertion: { method: 'copy' } })} />
            <span>
              <strong>Copy to clipboard only</strong>
            </span>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.insertion.restoreClipboard} onChange={(e) => void up({ insertion: { restoreClipboard: e.target.checked } })} />
          Restore my previous clipboard after pasting (skipped if the clipboard changed meanwhile)
        </label>
        <label className="check">
          <input type="checkbox" checked={s.insertion.flattenNewlinesInTerminals} onChange={(e) => void up({ insertion: { flattenNewlinesInTerminals: e.target.checked } })} />
          In terminals, replace line breaks with spaces so dictated text is never executed
        </label>
        <p className="hint">Mitterflow never presses Enter or submits anything. Password fields are skipped.</p>
      </section>

      <section className="card stack" aria-labelledby="s-priv">
        <h2 id="s-priv">History &amp; privacy</h2>
        <label className="check">
          <input type="checkbox" checked={s.history.enabled} onChange={(e) => void up({ history: { enabled: e.target.checked } })} />
          Save dictation history on this computer
        </label>
        <div className="grid2">
          <label className="field">
            Keep history for (days, 0 = forever)
            <input type="number" min={0} max={3650} value={s.history.retentionDays} onChange={(e) => void up({ history: { retentionDays: Number(e.target.value) } })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={s.history.keepAudio} onChange={(e) => void up({ history: { keepAudio: e.target.checked } })} disabled={!s.history.enabled} />
            <span>
              Keep audio recordings <span className="hint">— needed to retry recognition later. Off by default; turning it off deletes saved audio.</span>
            </span>
          </label>
        </div>
        <p className="hint">History is a plain SQLite file and is not encrypted. API keys are stored separately, encrypted with the OS keychain.</p>
        <div>
          <button className="btn small" onClick={() => void call('app.openDataFolder')}>
            Open data folder
          </button>
        </div>
      </section>

      <section className="card stack" aria-labelledby="s-app">
        <h2 id="s-app">Appearance &amp; startup</h2>
        <div className="grid2">
          <label className="field">
            Theme
            <select value={s.ui.theme} onChange={(e) => void up({ ui: { theme: e.target.value } })}>
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <div className="stack">
            <label className="check">
              <input type="checkbox" checked={s.ui.showOverlay} onChange={(e) => void up({ ui: { showOverlay: e.target.checked } })} />
              Show the recording indicator
            </label>
            <label className="check">
              <input type="checkbox" checked={s.ui.openAtLogin} onChange={(e) => void up({ ui: { openAtLogin: e.target.checked } })} />
              Open Mitterflow at login
            </label>
          </div>
        </div>
      </section>

      <section className="card stack" aria-labelledby="s-perm">
        <h2 id="s-perm">Permissions</h2>
        <PermissionWarnings showAll />
      </section>

      <section className="card stack" aria-labelledby="s-support">
        <h2 id="s-support">Support Mitterflow</h2>
        <p className="meta">Mitterflow is free and open source, with no ads, account or tracking. If it saves you some typing, a coffee helps keep it growing.</p>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn small primary" onClick={() => void call('app.openLink', { which: 'support' })}>
            ☕ Buy me a coffee
          </button>
          <button className="btn small" onClick={() => void call('app.openLink', { which: 'source' })}>
            Source on GitHub
          </button>
        </div>
      </section>

      <section className="card row spread">
        <span className="meta">Mitterflow — local-first dictation. No account, no telemetry.</span>
        <button className="btn small" onClick={() => navigate('onboarding')}>
          Run setup again
        </button>
      </section>
    </div>
  );
}
