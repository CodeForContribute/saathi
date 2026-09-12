import { app, globalShortcut, BrowserWindow } from 'electron';
import { ensureDirs, paths } from './config/paths.ts';
import { createTray, setTrayState, getTray } from './tray.ts';
import { createWindow, showWindow, toggleWindow, getWindow } from './window.ts';
import { registerIpc } from './ipc.ts';
import { Chat } from './chat.ts';
import { hasApiKey } from './llm/cloud/client.ts';
import { resourcesAreStale } from './safety/screen.ts';
import { getSettings } from './config/settings.ts';
import { seedIfEmpty } from './memory/seed.ts';

// Two instances would mean two schedulers and two writers on the same database.
if (!app.requestSingleInstanceLock()) app.exit(0);

const chat = new Chat();

app.on('second-instance', () => showWindow(getTray()));

// A menu bar app has no Dock icon and does not quit when its window closes.
app.dock?.hide();
app.on('window-all-closed', () => { /* stay resident */ });

app.whenReady().then(async () => {
  ensureDirs();
  seedIfEmpty();

  if (resourcesAreStale()) {
    console.warn(
      '[saathi] Crisis helpline numbers have not been re-verified in over 180 days. ' +
        `Check src/main/safety/resources.json.`,
    );
  }

  createWindow();
  createTray(
    () => { void quit(); },
    () => { showWindow(getTray()); getWindow()?.webContents.send('window:open-settings'); },
  );
  registerIpc(chat);

  if (!globalShortcut.register('Alt+Space', () => toggleWindow(getTray()))) {
    console.warn('[saathi] ⌥Space is taken by another app; set a different hotkey in settings.');
  }

  setTrayState(hasApiKey() ? 'normal' : 'auth-broken');

  // Without a key Saathi can't do anything, and a silent tray icon is a bad way
  // to communicate that. Show the window so the first thing he sees is the setup.
  if (!hasApiKey()) showWindow(getTray());

  if (getSettings().openAtLogin) {
    app.setLoginItemSettings({ openAtLogin: true });
  }

  console.log(`[saathi] ready — data in ${paths.root}`);
});

let quitting = false;
async function quit(): Promise<void> {
  if (quitting) return;
  quitting = true;
  globalShortcut.unregisterAll();
  await chat.end('quit');
  app.exit(0);
}

app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  void quit();
});

process.on('uncaughtException', (err) => {
  // A companion that dies silently is worse than one that errors visibly.
  console.error('[saathi] uncaught', err);
  setTrayState('degraded');
});

void BrowserWindow; // referenced by type imports only
