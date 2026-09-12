import { ipcMain, BrowserWindow } from 'electron';
import { Chat } from './chat.ts';
import { getSettings, updateSettings } from './config/settings.ts';
import { setApiKey } from './config/secrets.ts';
import { verifyKey, hasApiKey } from './llm/cloud/client.ts';
import { resources } from './safety/screen.ts';
import { setTrayState } from './tray.ts';
import { getWindow } from './window.ts';
import { paths } from './config/paths.ts';
import type { Settings } from '../shared/types.ts';

export function registerIpc(chat: Chat): void {
  ipcMain.handle('chat:open', () => chat.open('user'));

  ipcMain.on('chat:send', (event, text: string) => {
    const send = async (): Promise<void> => {
      const target = BrowserWindow.fromWebContents(event.sender);
      for await (const ev of chat.send(text)) {
        if (target?.isDestroyed()) break;
        target?.webContents.send('chat:stream', ev);
        if (ev.type === 'error' && ev.kind === 'auth') setTrayState('auth-broken');
      }
    };
    void send();
  });

  ipcMain.on('chat:stop', () => chat.stop());
  ipcMain.on('window:hide', () => getWindow()?.hide());

  ipcMain.handle('settings:get', () => getSettings());
  ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => updateSettings(patch));

  ipcMain.handle('health:get', () => {
    const s = chat.stats();
    return {
      authOk: hasApiKey(),
      spendUsd: s.spendUsd,
      spendUsdToday: s.spendUsdToday,
      turnsStored: s.turns,
      dbPath: paths.root,
    };
  });

  ipcMain.handle('auth:set-key', async (_e, key: string) => {
    try {
      setApiKey(key);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    const result = await verifyKey();
    setTrayState(result.ok ? 'normal' : 'auth-broken');
    return result;
  });

  ipcMain.handle('safety:resources', () => resources());
}
