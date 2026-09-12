import { contextBridge, ipcRenderer } from 'electron';
import type { SaathiApi, SessionInfo, Settings, StreamEvent, Health } from '../shared/types.ts';

/** The entire surface the renderer can touch. Nothing else crosses the bridge. */
const api: SaathiApi = {
  open: (): Promise<SessionInfo> => ipcRenderer.invoke('chat:open'),
  send: (text: string): void => { ipcRenderer.send('chat:send', text); },
  stop: (): void => { ipcRenderer.send('chat:stop'); },
  hide: (): void => { ipcRenderer.send('window:hide'); },

  onStream: (cb: (ev: StreamEvent) => void): (() => void) => {
    const handler = (_e: unknown, ev: StreamEvent): void => cb(ev);
    ipcRenderer.on('chat:stream', handler);
    return () => { ipcRenderer.removeListener('chat:stream', handler); };
  },

  onFocusInput: (cb: () => void): (() => void) => {
    const handler = (): void => cb();
    ipcRenderer.on('window:focus-input', handler);
    return () => { ipcRenderer.removeListener('window:focus-input', handler); };
  },

  getSettings: (): Promise<Settings> => ipcRenderer.invoke('settings:get'),
  setSettings: (patch: Partial<Settings>): Promise<Settings> =>
    ipcRenderer.invoke('settings:set', patch),
  getHealth: (): Promise<Health> => ipcRenderer.invoke('health:get'),
  setApiKey: (key: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('auth:set-key', key),
  getResources: () => ipcRenderer.invoke('safety:resources'),
};

contextBridge.exposeInMainWorld('saathi', api);
