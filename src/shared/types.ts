/** Types crossing the main <-> renderer boundary. No node imports allowed here. */

export type Mode = 'cloud' | 'local';

export type CloudModel = 'claude-opus-5' | 'claude-sonnet-5' | 'claude-haiku-4-5';

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  safetyFlag?: 'elevated';
}

/** Streamed from main to renderer while a reply is being generated. */
export type StreamEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool'; name: string; phase: 'start' | 'done'; detail?: string }
  | { type: 'safety'; level: 'elevated' }
  | { type: 'done'; costUsd?: number; cacheRead?: number; cacheWrite?: number }
  | { type: 'error'; kind: ErrorKind; message: string };

export type ErrorKind = 'auth' | 'rate_limit' | 'network' | 'backend' | 'config';

export interface SessionInfo {
  id: number;
  mode: Mode;
  model: string;
  openedBy: 'user' | 'hotkey' | 'nudge';
  /** Turns replayed from the previous session so the window isn't blank. */
  transcript: Turn[];
  /** Present when the session was opened cold and a bridge was built. */
  greeting?: string;
}

export interface Settings {
  model: CloudModel;
  quietHoursStart: string;   // 'HH:MM'
  quietHoursEnd: string;
  maxNudgesPerDay: number;
  onlyNudgeWhenActive: boolean;
  openAtLogin: boolean;
}

export interface Health {
  authOk: boolean;
  /** Running total spend, summed from the turns table. */
  spendUsd: number;
  spendUsdToday: number;
  turnsStored: number;
  dbPath: string;
}

export const DEFAULT_SETTINGS: Settings = {
  model: 'claude-opus-5',
  quietHoursStart: '23:30',
  quietHoursEnd: '08:30',
  maxNudgesPerDay: 1,
  onlyNudgeWhenActive: true,
  openAtLogin: true,
};

/**
 * The contract between preload and renderer. Declared here so neither side
 * imports across tsconfig project boundaries.
 */
export interface SaathiApi {
  open(): Promise<SessionInfo>;
  send(text: string): void;
  stop(): void;
  hide(): void;
  onStream(cb: (ev: StreamEvent) => void): () => void;
  onFocusInput(cb: () => void): () => void;
  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  getHealth(): Promise<Health>;
  setApiKey(key: string): Promise<{ ok: boolean; error?: string }>;
  getResources(): Promise<Array<{ name: string; detail: string; numbers: string[] }>>;
}
