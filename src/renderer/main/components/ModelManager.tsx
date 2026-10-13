import { useCallback, useEffect, useState } from 'react';
import type { DownloadProgress, ModelInfo } from '../../../shared/types';
import { call, onEvent } from '../api';
import { errorText, useApp } from '../context';

function mb(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(0)} MB`;
}

export function ModelManagerPanel() {
  const { settings, updateSettings, toast } = useApp();
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [dir, setDir] = useState('');
  const [progress, setProgress] = useState<Record<string, DownloadProgress>>({});
  const [verifying, setVerifying] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await call<{ models: ModelInfo[]; dir: string }>('models.list');
    setModels(r.models);
    setDir(r.dir);
  }, []);

  useEffect(() => {
    void load();
    return onEvent((e) => {
      if (e.type === 'download') {
        setProgress((p) => ({ ...p, [e.progress.modelId]: e.progress }));
        if (e.progress.state !== 'downloading' && e.progress.state !== 'verifying') void load();
        if (e.progress.state === 'error') toast({ kind: 'error', text: e.progress.error ?? 'Download failed' });
      }
      if (e.type === 'status') void load();
    });
  }, [load, toast]);

  const verify = async (id: string) => {
    setVerifying(id);
    try {
      const ok = await call<boolean>('models.verify', { id });
      toast(ok ? { kind: 'info', text: 'Checksum matches the published SHA-256.' } : { kind: 'error', text: 'Checksum mismatch — delete and download again.' });
      void load();
    } finally {
      setVerifying(null);
    }
  };

  const chooseFile = async () => {
    try {
      const p = await call<string | null>('models.chooseFile');
      if (p) toast({ kind: 'info', text: 'Using your model file' });
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    }
  };

  return (
    <div className="stack">
      {settings.asr.customModelPath && (
        <div className="notice row spread">
          <span>
            Using a custom model file: <span className="mono">{settings.asr.customModelPath}</span>
          </span>
          <button className="btn small" onClick={() => void call('models.clearCustom')}>
            Use catalog model
          </button>
        </div>
      )}
      {models.filter((m) => !m.language).map((m) => {
        const p = progress[m.id];
        const downloading = p && (p.state === 'downloading' || p.state === 'verifying');
        const selected = !settings.asr.customModelPath && settings.asr.localModelId === m.id;
        return (
          <div key={m.id} className="list-item">
            <div className="row spread">
              <label className="check">
                <input type="radio" name="model" checked={selected} onChange={() => void updateSettings({ asr: { localModelId: m.id, customModelPath: null } })} />
                <span>
                  <strong>{m.label}</strong> {m.recommended && <span className="badge accent">Recommended</span>} <span className="meta">{mb(m.sizeBytes)}</span>
                  <div className="hint">{m.notes}</div>
                </span>
              </label>
              <div className="row">
                {m.installed ? (
                  <>
                    <span className="badge ok">Installed{m.verified ? ' · verified' : ''}</span>
                    <button className="btn small" disabled={verifying === m.id} onClick={() => void verify(m.id)}>
                      {verifying === m.id ? 'Checking…' : 'Verify'}
                    </button>
                    <button className="btn small danger" onClick={() => void call('models.delete', { id: m.id })}>
                      Delete
                    </button>
                  </>
                ) : downloading ? (
                  <button className="btn small" onClick={() => void call('models.cancel', { id: m.id })}>
                    Cancel
                  </button>
                ) : (
                  <button className="btn small primary" onClick={() => void call('models.download', { id: m.id })}>
                    {p?.state === 'cancelled' ? 'Resume download' : 'Download'}
                  </button>
                )}
              </div>
            </div>
            {downloading && (
              <div className="stack" style={{ gap: 4 }}>
                <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((p.receivedBytes / p.totalBytes) * 100)}>
                  <div style={{ width: `${(p.receivedBytes / p.totalBytes) * 100}%` }} />
                </div>
                <span className="meta">{p.state === 'verifying' ? 'Verifying SHA-256…' : `${mb(p.receivedBytes)} of ${mb(p.totalBytes)}`}</span>
              </div>
            )}
            {p?.state === 'error' && <div className="notice danger">{p.error}</div>}
          </div>
        );
      })}
      <h2 style={{ marginTop: 10 }}>Language specialists</h2>
      {models.filter((m) => m.language).map((m) => {
        const lang = m.language as 'gu' | 'hi' | 'ta' | 'te' | 'kn';
        const langName = { gu: 'Gujarati', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', kn: 'Kannada' }[lang];
        const enabled = settings.asr.languageModels[lang] === m.id;
        return (
          <div key={m.id} className="list-item">
            <div className="row spread">
              <label className="check">
                <input type="checkbox" checked={enabled} disabled={!m.installed} onChange={(e) => void updateSettings({ asr: { languageModels: { [lang]: e.target.checked ? m.id : null } } })} />
                <span>
                  <strong>{m.label}</strong> <span className="badge accent">{langName}</span> <span className="meta">{mb(m.sizeBytes)}</span>
                  <div className="hint">{m.notes}</div>
                </span>
              </label>
              {m.installed ? (
                <span className="badge ok">Installed{enabled ? ' · in use for ' + langName : ''}</span>
              ) : (
                <span className="badge">Not installed</span>
              )}
            </div>
            {!m.installed && (
              <span className="hint">
                Not hosted as a download. Build it once with <span className="mono">bash scripts/convert-indic-model.sh {langName.toLowerCase()}</span> (needs Python and ~8 GB of temporary disk).
              </span>
            )}
          </div>
        );
      })}
      <div className="row spread">
        <span className="hint">
          Source: huggingface.co/ggerganov/whisper.cpp (pinned revision). Whisper weights © OpenAI, MIT license. Files are stored in <span className="mono">{dir}</span>.
        </span>
        <button className="btn small" onClick={() => void chooseFile()}>
          Use a model file…
        </button>
      </div>
    </div>
  );
}
