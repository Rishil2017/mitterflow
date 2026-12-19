import { useState } from 'react';
import type { HoldShortcut } from '../../../shared/settings';
import { prettyAccel } from '../pages/Home';

/** Hold-to-talk choices. Single modifiers that are rarely used alone work best. */
export const HOLD_OPTIONS: Array<{ id: string; label: string; value: HoldShortcut | null }> = [
  { id: 'rightOption', label: 'Right Option ⌥ (recommended)', value: { modifiers: ['rightOption'], keyCode: null } },
  { id: 'rightCommand', label: 'Right Command ⌘', value: { modifiers: ['rightCommand'], keyCode: null } },
  { id: 'fn', label: 'fn / Globe 🌐', value: { modifiers: ['fn'], keyCode: null } },
  { id: 'rightControl', label: 'Right Control ⌃', value: { modifiers: ['rightControl'], keyCode: null } },
  { id: 'rightShift', label: 'Right Shift ⇧', value: { modifiers: ['rightShift'], keyCode: null } },
  { id: 'leftCtrlOpt', label: 'Left Control ⌃ + Left Option ⌥', value: { modifiers: ['leftControl', 'leftOption'], keyCode: null } },
  { id: 'off', label: 'Off', value: null },
];

export function holdOptionId(value: HoldShortcut | null): string {
  const found = HOLD_OPTIONS.find((o) => JSON.stringify(o.value?.modifiers?.slice().sort() ?? null) === JSON.stringify(value?.modifiers?.slice().sort() ?? null) && (o.value?.keyCode ?? null) === (value?.keyCode ?? null));
  return found?.id ?? 'custom';
}

const KEY_NAMES: Record<string, string> = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return', Tab: 'Tab' };

/** Records an Electron accelerator from a key press. Requires at least one modifier. */
export function AcceleratorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!recording) return;
    e.preventDefault();
    if (e.key === 'Escape') {
      setRecording(false);
      setHint(null);
      return;
    }
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    const mods: string[] = [];
    if (e.ctrlKey) mods.push('Control');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Command');
    let key = KEY_NAMES[e.key] ?? '';
    if (!key) {
      if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
      else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
      else if (/^F\d{1,2}$/.test(e.key)) key = e.key;
    }
    if (!key) {
      setHint('That key is not supported; try a letter, number, Space or F-key.');
      return;
    }
    if (mods.length === 0 && !/^F\d{1,2}$/.test(key)) {
      setHint('Add at least one modifier (⌃ ⌥ ⇧ ⌘) so the shortcut does not interfere with typing.');
      return;
    }
    onChange([...mods, key].join('+'));
    setRecording(false);
    setHint(null);
  };

  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row">
        <button type="button" className="btn" aria-label={`${label}: ${value || 'not set'}. Press to record a new shortcut.`} onClick={() => setRecording(true)} onKeyDown={onKeyDown} onKeyUp={(e) => e.preventDefault()} onBlur={() => setRecording(false)}>
          {recording ? 'Press keys… (Esc to cancel)' : value ? prettyAccel(value) : 'Not set'}
        </button>
        {value && (
          <button type="button" className="btn small" onClick={() => onChange('')}>
            Clear
          </button>
        )}
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
