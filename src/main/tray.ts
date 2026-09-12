/**
 * Menu bar presence. The icon carries health state, because an always-on companion
 * that has silently stopped working is the worst failure this app has.
 */
import { Tray, Menu, nativeImage, app } from 'electron';
import { join } from 'node:path';
import { toggleWindow } from './window.ts';

export type TrayState = 'normal' | 'degraded' | 'auth-broken';

let tray: Tray | undefined;

function iconPath(state: TrayState): string {
  const dir = app.isPackaged
    ? join(process.resourcesPath, 'icons')
    : join(app.getAppPath(), 'resources', 'icons');
  const file = state === 'normal' ? 'trayTemplate.png' : 'trayAlertTemplate.png';
  return join(dir, file);
}

export function createTray(onQuit: () => void, onSettings: () => void): Tray {
  const img = nativeImage.createFromPath(iconPath('normal'));
  img.setTemplateImage(true); // follows light/dark menu bar automatically
  tray = new Tray(img);
  tray.setToolTip('Saathi');

  tray.on('click', () => toggleWindow(tray));
  tray.on('right-click', () => {
    tray?.popUpContextMenu(
      Menu.buildFromTemplate([
        { label: 'Talk to Saathi', click: () => toggleWindow(tray) },
        { type: 'separator' },
        { label: 'Settings…', click: onSettings },
        { label: 'Quit Saathi', click: onQuit },
      ]),
    );
  });

  return tray;
}

export function setTrayState(state: TrayState): void {
  if (!tray) return;
  const img = nativeImage.createFromPath(iconPath(state));
  img.setTemplateImage(true);
  tray.setImage(img);
  tray.setToolTip(
    state === 'auth-broken' ? 'Saathi — API key needs attention'
      : state === 'degraded' ? 'Saathi — something is failing'
      : 'Saathi',
  );
}

export function getTray(): Tray | undefined {
  return tray;
}
