import { useEffect, useState } from 'react';
import type { DictationResult } from '../../../shared/types';
import { call, onEvent } from '../api';
import { errorText, formatMs, useApp } from '../context';
import { PermissionWarnings } from '../components/PermissionWarnings';

export function Home() {
  const { status, toast, navigate } = useApp();
  const [result, setResult] = useState<DictationResult | null>(status.lastResult);

  useEffect(() => onEvent((e) => e.type === 'result' && setResult(e.result)), []);
  useEffect(() => setResult(status.lastResult), [status.lastResult]);

  const phase = status.phase;
  const ready = status.asr.readiness.state === 'ready' || status.asr.readiness.state === 'starting';

  const toggle = async () => {
    try {
      await call('session.toggle');
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    }
  };

  const copy = async () => {
    if (await call<boolean>('session.copyLast')) toast({ kind: 'info', text: 'Copied to clipboard' });
  };

  return (
    <div className="page">
      <div className="row spread">
        <div>
          <h1>Home</h1>
          <p className="sub">Dictate anywhere: hold your shortcut, speak, release.</p>
        </div>
        <span className={`badge ${status.asr.mode === 'cloud' ? 'warn' : 'ok'}`} title={status.asr.mode === 'cloud' ? 'Audio is uploaded to the selected cloud provider' : 'Audio never leaves this computer'}>
          {status.asr.mode === 'cloud' ? 'Cloud recognition — audio is uploaded' : 'Local recognition — audio stays on this Mac'}
        </span>
      </div>

      <PermissionWarnings />

      {status.asr.readiness.state === 'not-configured' && (
        <div className="notice warn row spread">
          <span>{status.asr.mode === 'cloud' ? 'Cloud recognition needs an API key.' : 'No speech model is installed yet.'}</span>
          <button className="btn primary small" onClick={() => navigate('settings')}>
            Set up
          </button>
        </div>
      )}
      {status.asr.readiness.state === 'error' && <div className="notice danger">Recognizer problem: {status.asr.readiness.detail}</div>}

      <div className="grid2">
        <section className="card stack" aria-labelledby="how">
          <h2 id="how">Shortcuts</h2>
          <div className="row spread">
            <span>Hold to talk</span>
            {status.shortcuts.pushToTalk ? <kbd>{status.shortcuts.pushToTalk}</kbd> : <span className="meta">Off</span>}
          </div>
          <div className="row spread">
            <span>Start / stop</span>
            {status.shortcuts.toggle ? <kbd>{prettyAccel(status.shortcuts.toggle)}</kbd> : <span className="meta">Off</span>}
          </div>
          <div className="row spread">
            <span>Cancel</span>
            <kbd>Esc</kbd>
          </div>
          <div className="row spread">
            <span>Paste last transcript</span>
            {status.shortcuts.pasteLast ? <kbd>{prettyAccel(status.shortcuts.pasteLast)}</kbd> : <span className="meta">Off</span>}
          </div>
          {status.shortcuts.errors.map((e) => (
            <div key={e} className="notice warn">
              {e}
            </div>
          ))}
        </section>

        <section className="card stack" aria-labelledby="engine">
          <h2 id="engine">Engine</h2>
          <div className="row spread">
            <span>Recognition</span>
            <span className="meta" style={{ textAlign: 'right' }}>
              {status.asr.label}
            </span>
          </div>
          <div className="row spread">
            <span>Status</span>
            <span className="meta">{status.asr.readiness.detail}</span>
          </div>
          <div className="row spread">
            <span>Cleanup</span>
            <span className="meta">
              {status.cleanup.label}
              {status.cleanup.usesNetwork ? ' (uses network)' : ''}
            </span>
          </div>
          <div className="row" style={{ marginTop: 'auto' }}>
            <button className={`btn ${phase === 'recording' ? 'primary' : ''}`} onClick={toggle} disabled={!ready || (phase !== 'idle' && phase !== 'recording')}>
              {phase === 'recording' ? '■ Stop' : phase === 'idle' ? '● Try it here' : 'Working…'}
            </button>
            {phase !== 'idle' && (
              <button className="btn" onClick={() => void call('session.cancel')}>
                Cancel
              </button>
            )}
          </div>
          <p className="hint">“Try it here” records into this window and shows the transcript below instead of typing it anywhere.</p>
        </section>
      </div>

      <section className="card stack" aria-labelledby="last">
        <div className="row spread">
          <h2 id="last" style={{ margin: 0 }}>
            Last transcript
          </h2>
          {result && (
            <div className="row">
              <button className="btn small" onClick={copy}>
                Copy
              </button>
            </div>
          )}
        </div>
        {status.lastError && <div className="notice warn">{status.lastError} The text is safe here — use Copy, or the paste-last shortcut once your cursor is where you want it.</div>}
        {result ? (
          <>
            <div className="transcript">{result.finalText}</div>
            {result.cleanupNote && <div className="notice warn">{result.cleanupNote}</div>}
            {result.finalText !== result.rawText && (
              <details>
                <summary className="meta">Raw recognizer output</summary>
                <div className="transcript" style={{ fontSize: 13, marginTop: 6 }}>
                  {result.rawText}
                </div>
              </details>
            )}
            <div className="meta">
              {result.provider} · {result.model} · language {result.language ?? 'unknown'} · cleanup {result.cleanup} · {(result.audioDurationMs / 1000).toFixed(1)} s audio
              {result.targetApp ? ` · into ${result.targetApp}` : ''}
            </div>
            <table aria-label="Latency by stage">
              <thead>
                <tr>
                  <th>Capture finalize</th>
                  <th>Recognition</th>
                  <th>Cleanup</th>
                  <th>Insertion</th>
                  <th>Stop → done</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{formatMs(result.timings.captureFinalizeMs)}</td>
                  <td>{formatMs(result.timings.asrMs)}</td>
                  <td>{formatMs(result.timings.formattingMs)}</td>
                  <td>{formatMs(result.timings.insertionMs)}</td>
                  <td>
                    <strong>{formatMs(result.timings.stopToDoneMs)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </>
        ) : (
          <div className="empty">Nothing dictated yet in this session.</div>
        )}
      </section>
    </div>
  );
}

export function prettyAccel(accel: string): string {
  return accel
    .replace(/CommandOrControl|CmdOrCtrl/g, '⌘')
    .replace(/Command|Cmd/g, '⌘')
    .replace(/Control|Ctrl/g, '⌃')
    .replace(/Alt|Option/g, '⌥')
    .replace(/Shift/g, '⇧')
    .replace(/\+/g, ' ');
}
