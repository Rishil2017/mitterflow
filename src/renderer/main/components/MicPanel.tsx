import { useCallback, useEffect, useState } from 'react';
import type { MicDevice } from '../../../shared/types';
import { call, onEvent } from '../api';
import { errorText, useApp } from '../context';

export interface MicTestResult {
  deviceLabel: string;
  usedFallbackDevice: boolean;
  peakDb: number | null;
  durationMs: number;
  threshold: number;
}

/** Microphone picker with a real level meter test (records a few seconds, nothing is stored). */
export function MicPanel({ onTested }: { onTested?: (r: MicTestResult) => void }) {
  const { settings, updateSettings, toast, status } = useApp();
  const [devices, setDevices] = useState<MicDevice[]>([]);
  const [level, setLevel] = useState(0);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<MicTestResult | null>(null);

  const loadDevices = useCallback(async () => {
    try {
      setDevices(await call<MicDevice[]>('audio.devices'));
    } catch {
      setDevices([]);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
    return onEvent((e) => {
      if (e.type === 'mic-level') setLevel(e.level);
      if (e.type === 'status') void loadDevices();
    });
  }, [loadDevices]);

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const r = await call<MicTestResult>('audio.micTest', { seconds: 3 });
      setResult(r);
      onTested?.(r);
      void loadDevices(); // labels become available after permission is granted
    } catch (err) {
      toast({ kind: 'error', text: errorText(err) });
    } finally {
      setTesting(false);
      setLevel(0);
    }
  };

  const selectedMissing = settings.audio.deviceId && devices.length > 0 && !devices.some((d) => d.deviceId === settings.audio.deviceId);

  return (
    <div className="stack">
      <label className="field">
        Microphone
        <select
          value={settings.audio.deviceId ?? ''}
          onChange={(e) => {
            const d = devices.find((x) => x.deviceId === e.target.value);
            void updateSettings({ audio: { deviceId: e.target.value || null, deviceLabel: d?.label ?? null } });
          }}
        >
          <option value="">System default</option>
          {devices
            .filter((d) => d.deviceId !== 'default')
            .map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label}
              </option>
            ))}
          {selectedMissing && <option value={settings.audio.deviceId!}>{settings.audio.deviceLabel ?? 'Saved microphone'} (not connected)</option>}
        </select>
      </label>
      {selectedMissing && <div className="notice warn">The saved microphone is not connected. Mitterflow will use the system default until it is back.</div>}
      {status.permissions.microphone === 'denied' && <div className="notice danger">Microphone access is denied. Allow Mitterflow in System Settings → Privacy & Security → Microphone.</div>}
      <div className="row">
        <button className="btn" onClick={() => void test()} disabled={testing || status.phase !== 'idle'}>
          {testing ? 'Listening… speak now' : 'Test microphone (3 s)'}
        </button>
        <div className="meter-bar" style={{ flex: 1, minWidth: 120 }} aria-label="Input level" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={level}>
          <div style={{ width: `${Math.min(100, level * 100)}%` }} />
        </div>
      </div>
      {result && (
        <div className={`notice ${result.peakDb !== null && result.peakDb >= result.threshold ? 'ok' : 'warn'}`}>
          {result.peakDb !== null && result.peakDb >= result.threshold
            ? `Heard you on “${result.deviceLabel}” (peak ${result.peakDb.toFixed(1)} dBFS).`
            : `Very little sound on “${result.deviceLabel}” (peak ${result.peakDb === null ? '−∞' : result.peakDb.toFixed(1)} dBFS, silence threshold ${result.threshold} dBFS). Check the microphone or speak closer.`}
          {result.usedFallbackDevice && ' The selected microphone was missing, so the default was used.'}
        </div>
      )}
    </div>
  );
}
