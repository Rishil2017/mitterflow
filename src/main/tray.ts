import { Menu, nativeImage, Tray } from 'electron';
import type { SessionPhase } from '../shared/types';
import { assetPath } from './paths';

export interface TrayDeps {
  getStatus: () => { phase: SessionPhase; hasLast: boolean; pushToTalk: string | null; toggle: string; asrLabel: string };
  toggle: () => void;
  copyLast: () => void;
  open: (page?: string) => void;
  quit: () => void;
}

export interface TrayController {
  refresh(): void;
}

const PHASE_LABEL: Record<SessionPhase, string> = {
  idle: 'Ready',
  recording: 'Recording…',
  transcribing: 'Transcribing…',
  formatting: 'Formatting…',
  inserting: 'Inserting…',
};

export function createTray(deps: TrayDeps): TrayController {
  const idleIcon = nativeImage.createFromPath(assetPath('trayTemplate.png'));
  const activeIcon = nativeImage.createFromPath(assetPath('trayActiveTemplate.png'));
  idleIcon.setTemplateImage(true);
  activeIcon.setTemplateImage(true);
  const tray = new Tray(idleIcon);
  tray.setToolTip('Mitterflow');

  const refresh = () => {
    const s = deps.getStatus();
    tray.setImage(s.phase === 'idle' ? idleIcon : activeIcon);
    const menu = Menu.buildFromTemplate([
      { label: `Mitterflow — ${PHASE_LABEL[s.phase]}`, enabled: false },
      { label: s.asrLabel, enabled: false },
      { type: 'separator' },
      { label: s.phase === 'recording' ? 'Stop dictation' : 'Start dictation', accelerator: s.toggle || undefined, enabled: s.phase === 'idle' || s.phase === 'recording', click: deps.toggle },
      { label: s.pushToTalk ? `Hold ${s.pushToTalk} to talk` : 'Hold-to-talk off', enabled: false },
      { label: 'Copy last transcript', enabled: s.hasLast, click: deps.copyLast },
      { type: 'separator' },
      { label: 'Open Mitterflow', click: () => deps.open() },
      { label: 'History', click: () => deps.open('history') },
      { label: 'Settings', click: () => deps.open('settings') },
      { type: 'separator' },
      { label: 'Quit Mitterflow', role: 'quit', click: deps.quit },
    ]);
    tray.setContextMenu(menu);
  };
  refresh();
  return { refresh };
}
