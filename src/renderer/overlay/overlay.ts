import type { OverlayState } from '../../shared/types';

interface OverlayBridge {
  onState(cb: (state: OverlayState) => void): void;
  action(action: 'copy' | 'dismiss' | 'cancel'): void;
}

const bridge = (window as unknown as { mitterflowOverlay: OverlayBridge }).mitterflowOverlay;
const pill = document.getElementById('pill')!;
const text = document.getElementById('text')!;
const meter = document.getElementById('meter') as HTMLCanvasElement;
const copyBtn = document.getElementById('copy') as HTMLButtonElement;
const dismissBtn = document.getElementById('dismiss') as HTMLButtonElement;
const ctx = meter.getContext('2d')!;

// Rolling history of real microphone levels (one sample per state update, ~20/s).
const levels: number[] = new Array(30).fill(0);

function drawMeter(): void {
  const dpr = window.devicePixelRatio || 1;
  if (meter.width !== 120 * dpr) {
    meter.width = 120 * dpr;
    meter.height = 28 * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, 120, 28);
  const color = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff6a4d';
  ctx.fillStyle = color;
  const bw = 2.5;
  const gap = 1.5;
  levels.forEach((lv, i) => {
    const h = Math.max(2, Math.min(26, lv * 26));
    ctx.fillRect(i * (bw + gap), (28 - h) / 2, bw, h);
  });
}

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

bridge.onState((state) => {
  pill.className = 'pill';
  const busy = state.phase === 'transcribing' || state.phase === 'formatting' || state.phase === 'inserting';
  if (state.phase === 'recording') pill.classList.add('recording');
  if (busy) pill.classList.add('busy');
  if (state.phase === 'error' || state.phase === 'cancelled') pill.classList.add('error');
  if (state.phase === 'done') pill.classList.add('done');

  meter.hidden = state.phase !== 'recording';
  if (state.phase === 'recording') {
    levels.shift();
    levels.push(state.level);
    drawMeter();
    text.textContent = `${fmt(state.elapsedMs)} · ${state.trigger === 'push-to-talk' ? 'release to finish' : 'Esc to cancel'}`;
  } else {
    levels.fill(0);
    text.textContent = state.message ?? '';
  }
  copyBtn.hidden = !state.canCopy;
  dismissBtn.hidden = !state.canCopy;
});

copyBtn.addEventListener('click', () => bridge.action('copy'));
dismissBtn.addEventListener('click', () => bridge.action('dismiss'));
