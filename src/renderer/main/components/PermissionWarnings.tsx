import { call } from '../api';
import { useApp } from '../context';

type Which = 'microphone' | 'accessibility' | 'inputMonitoring';

export function PermissionWarnings({ showAll = false }: { showAll?: boolean }) {
  const { status, refreshStatus } = useApp();
  const p = status.permissions;
  if (p.platform !== 'darwin') {
    return showAll ? <div className="notice">Native shortcut and insertion permissions are only implemented for macOS in this build.</div> : null;
  }
  const items: Array<{ which: Which; ok: boolean | null; title: string; why: string }> = [
    { which: 'microphone', ok: p.microphone === 'granted', title: 'Microphone', why: 'Needed to hear you. Audio is only captured while you dictate.' },
    { which: 'accessibility', ok: p.accessibility, title: 'Accessibility', why: 'Needed to check the focused field and paste your text into other apps.' },
    { which: 'inputMonitoring', ok: p.inputMonitoring, title: 'Input Monitoring', why: 'Needed for hold-to-talk: Mitterflow watches only your shortcut key, never what you type.' },
  ];
  const missing = items.filter((i) => i.ok !== true);
  if (!showAll && missing.length === 0) return null;

  const request = async (which: Which) => {
    await call('permissions.request', { which });
    // macOS often needs the user to flip the switch in System Settings themselves.
    await call('permissions.openSettings', { which });
    refreshStatus();
  };

  return (
    <div className="stack">
      {(showAll ? items : missing).map((i) => (
        <div key={i.which} className={`notice row spread ${i.ok ? 'ok' : 'warn'}`}>
          <div>
            <strong>{i.title}</strong> {i.ok ? '— granted' : '— not granted'}
            <div className="hint">{i.why}</div>
          </div>
          {!i.ok && (
            <button className="btn small" onClick={() => void request(i.which)}>
              Grant…
            </button>
          )}
        </div>
      ))}
      {!p.helperRunning && <div className="notice danger">The Mitterflow helper is not running, so shortcuts and insertion are unavailable. It restarts automatically; if this persists, reinstall the app.</div>}
      {(missing.some((m) => m.which !== 'microphone') || showAll) && (
        <div className="notice stack" style={{ gap: 6 }}>
          <div className="row spread">
            <strong>Switch already ON in System Settings but still “not granted”?</strong>
            <button className="btn small" onClick={() => void call('permissions.recheck').then(refreshStatus)}>
              Re-check
            </button>
          </div>
          <span className="hint">
            macOS remembers permissions per app build. If Mitterflow was updated or rebuilt, the old entry no longer applies: select Mitterflow in the list, remove it with the “−” button, then add it again with “+” (or turn it on when Mitterflow asks). If macOS offers “Quit &amp; Reopen”, choose it.
          </span>
        </div>
      )}
    </div>
  );
}
