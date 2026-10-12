import { useEffect, useState } from 'react';
import type { DictationResult } from '../../../shared/types';
import { call, onEvent } from '../api';
import { errorText, useApp } from '../context';
import { MicPanel } from '../components/MicPanel';
import { ModelManagerPanel } from '../components/ModelManager';
import { PermissionWarnings } from '../components/PermissionWarnings';
import { AcceleratorInput, HOLD_OPTIONS, holdOptionId } from '../components/ShortcutInputs';

const STEPS = ['Welcome', 'Permissions', 'Microphone', 'Shortcuts', 'Speech model', 'Try it'] as const;

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { status, settings, updateSettings, toast } = useApp();
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<DictationResult | null>(null);

  useEffect(() => onEvent((e) => e.type === 'result' && setResult(e.result)), []);

  const finish = async () => {
    await updateSettings({ onboardingComplete: true });
    onDone();
  };

  const testDictation = async () => {
    try {
      await call('session.testDictation');
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    }
  };

  const ready = status.asr.readiness.state === 'ready' || status.asr.readiness.state === 'starting';

  return (
    <div className="page" style={{ maxWidth: 680 }}>
      <div className="steps" aria-hidden="true">
        {STEPS.map((s, i) => (
          <span key={s} className={i <= step ? 'on' : ''} />
        ))}
      </div>
      <p className="meta">
        Step {step + 1} of {STEPS.length} · {STEPS[step]}
      </p>

      {step === 0 && (
        <section className="card stack">
          <h1>Welcome to Mitterflow</h1>
          <p>Hold a key, speak, and your words appear in whatever app you are typing in — email, chat, documents, code editors.</p>
          <ul className="stack" style={{ paddingLeft: 18, margin: 0 }}>
            <li>Speech recognition runs locally with whisper.cpp. No account, no telemetry.</li>
            <li>English and Hindi work well locally; mixed Hindi-English depends on the script setting; Gujarati is experimental (low accuracy with local models).</li>
            <li>Cloud recognition with your own API key is optional and always labelled.</li>
          </ul>
        </section>
      )}

      {step === 1 && (
        <section className="card stack">
          <h1>Permissions</h1>
          <p className="sub">macOS asks you to approve each one. Mitterflow listens to the microphone only while you dictate, and watches only your shortcut key.</p>
          <PermissionWarnings showAll />
        </section>
      )}

      {step === 2 && (
        <section className="card stack">
          <h1>Microphone</h1>
          <p className="sub">Pick a microphone and say a few words to check the level.</p>
          <MicPanel />
        </section>
      )}

      {step === 3 && (
        <section className="card stack">
          <h1>Shortcuts</h1>
          <label className="field">
            Hold to talk
            <select
              value={holdOptionId(settings.shortcuts.pushToTalk)}
              onChange={(e) => {
                const opt = HOLD_OPTIONS.find((o) => o.id === e.target.value);
                if (opt) void updateSettings({ shortcuts: { pushToTalk: opt.value } });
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
            <AcceleratorInput label="Toggle shortcut" value={settings.shortcuts.toggle} onChange={(v) => void updateSettings({ shortcuts: { toggle: v } })} />
          </div>
          {status.shortcuts.errors.map((e) => (
            <div key={e} className="notice warn">
              {e}
            </div>
          ))}
        </section>
      )}

      {step === 4 && (
        <section className="card stack">
          <h1>Speech model</h1>
          <p className="sub">Download the recommended multilingual model once (about 574 MB). After that, dictation works offline.</p>
          <ModelManagerPanel />
          <p className="hint">Prefer cloud recognition with your own API key? You can switch in Settings → Speech recognition.</p>
        </section>
      )}

      {step === 5 && (
        <section className="card stack">
          <h1>Try a dictation</h1>
          <p className="sub">Press Start, say a sentence, then press Stop. The transcript appears here (nothing is typed into other apps during this test).</p>
          {!ready && <div className="notice warn">The recognizer is not ready: {status.asr.readiness.detail}</div>}
          <div className="row">
            <button className="btn primary big" disabled={!ready || (status.phase !== 'idle' && status.phase !== 'recording')} onClick={() => void testDictation()}>
              {status.phase === 'recording' ? '■ Stop' : status.phase === 'idle' ? '● Start' : 'Transcribing…'}
            </button>
            {status.phase !== 'idle' && (
              <button className="btn" onClick={() => void call('session.cancel')}>
                Cancel
              </button>
            )}
          </div>
          {result && (
            <div className="notice ok stack">
              <div className="transcript">{result.finalText}</div>
              <span className="meta">
                {result.model} · language {result.language ?? '?'} · recognized in {result.timings.asrMs ? `${Math.round(result.timings.asrMs)} ms` : '—'}
              </span>
            </div>
          )}
          {status.lastError && !result && <div className="notice warn">{status.lastError}</div>}
          <p className="hint">
            Next, try it for real: click into any text field, hold <kbd>{status.shortcuts.pushToTalk ?? 'your shortcut'}</kbd>, speak, and release.
          </p>
        </section>
      )}

      <div className="row spread">
        <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>
          Back
        </button>
        <div className="row">
          <button className="btn" onClick={() => void finish()}>
            Skip setup
          </button>
          {step < STEPS.length - 1 ? (
            <button className="btn primary" onClick={() => setStep(step + 1)}>
              Continue
            </button>
          ) : (
            <button className="btn primary" onClick={() => void finish()}>
              Finish
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
