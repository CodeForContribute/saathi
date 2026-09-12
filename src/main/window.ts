/**
 * The chat window. Positioned under the tray icon like a menu-bar popover, but
 * deliberately NOT hide-on-blur: a reply streaming in must survive you alt-tabbing
 * away to check the thing you're talking about.
 */
import { BrowserWindow, screen, app, type Tray } from 'electron';
import { join } from 'node:path';

const WIDTH = 420;
const HEIGHT = 560;

let win: BrowserWindow | undefined;

export function createWindow(): BrowserWindow {
  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    frame: false,
    resizable: true,
    minWidth: 360,
    minHeight: 400,
    fullscreenable: false,
    skipTaskbar: true,
    // Rounded, translucent panel that sits above other windows like a popover.
    vibrancy: 'under-window',
    visualEffectState: 'active',
    transparent: true,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
    },
  });

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  }

  win.on('closed', () => { win = undefined; });
  return win;
}

export function getWindow(): BrowserWindow | undefined {
  return win;
}

/** Centre the window under the tray icon, clamped to the display it lives on. */
function positionUnder(tray: Tray | undefined): void {
  if (!win) return;
  const bounds = tray?.getBounds();
  if (!bounds || bounds.width === 0) {
    win.center();
    return;
  }

  const display = screen.getDisplayMatching(bounds);
  const { x: wax, width: waw } = display.workArea;
  const { width: w, height: h } = win.getBounds();

  let x = Math.round(bounds.x + bounds.width / 2 - w / 2);
  x = Math.max(wax + 8, Math.min(x, wax + waw - w - 8));
  const y = Math.round(bounds.y + bounds.height + 4);

  win.setBounds({ x, y, width: w, height: h });
}

export function toggleWindow(tray?: Tray): void {
  const w = win ?? createWindow();
  if (w.isVisible() && w.isFocused()) {
    w.hide();
    return;
  }
  showWindow(tray);
}

export function showWindow(tray?: Tray): void {
  const w = win ?? createWindow();
  positionUnder(tray);
  w.show();
  w.focus();
  app.focus({ steal: true });
}
