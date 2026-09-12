/**
 * Owns the live conversation: which session is open, routing a message to the
 * right backend, and consolidating when it ends.
 */
import { MemoryStore } from './memory/store.ts';
import { CloudSession } from './llm/cloud/session.ts';
import { consolidate } from './memory/consolidate.ts';
import { getSettings } from './config/settings.ts';
import type { Mode, SessionInfo, StreamEvent, Turn } from '../shared/types.ts';

/** A conversation left open this long is over; consolidate and start fresh next time. */
const IDLE_END_MS = 10 * 60 * 1000;

export class Chat {
  private store?: MemoryStore;
  private session?: CloudSession;
  private sessionId?: number;
  private mode: Mode = 'cloud';
  private idleTimer?: NodeJS.Timeout;
  private turns: Turn[] = [];
  private inFlight?: AbortController;

  /** Opens a session if none is live, otherwise returns the one in progress. */
  open(openedBy: 'user' | 'hotkey' | 'nudge'): SessionInfo {
    if (this.sessionId && this.store && this.session) {
      return {
        id: this.sessionId, mode: this.mode,
        model: getSettings().model, openedBy, transcript: this.turns,
      };
    }

    const model = getSettings().model;
    this.store = new MemoryStore(this.mode);
    this.sessionId = this.store.startSession(model, openedBy);
    this.session = new CloudSession({
      store: this.store, model, sessionId: this.sessionId,
    });
    this.turns = [];
    this.touch();

    return {
      id: this.sessionId, mode: this.mode, model, openedBy, transcript: [],
    };
  }

  async *send(text: string): AsyncGenerator<StreamEvent> {
    if (!this.session) this.open('user');
    this.touch();

    this.inFlight?.abort();
    this.inFlight = new AbortController();

    this.turns.push({ role: 'user', text, createdAt: Date.now() });
    let reply = '';

    for await (const ev of this.session!.send(text, this.inFlight.signal)) {
      if (ev.type === 'text') reply += ev.delta;
      yield ev;
    }

    if (reply.trim()) {
      this.turns.push({ role: 'assistant', text: reply, createdAt: Date.now() });
    }
    this.touch();
  }

  stop(): void {
    this.inFlight?.abort();
  }

  /** Restart the idle clock; the session closes itself once he stops talking. */
  private touch(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => void this.end('idle'), IDLE_END_MS);
  }

  async end(reason: 'user' | 'idle' | 'quit'): Promise<void> {
    clearTimeout(this.idleTimer);
    const { store, sessionId } = this;
    if (!store || !sessionId) return;

    this.session = undefined;
    this.sessionId = undefined;
    store.endSession(sessionId);

    // Consolidation is a background nicety — never let it take the app down.
    try {
      if (this.turns.length >= 2) await consolidate(store, sessionId, this.turns);
    } catch (err) {
      console.error('[saathi] consolidation failed', err);
    }
    this.turns = [];
    void reason;
  }

  stats() {
    const store = this.store ?? new MemoryStore('cloud');
    return store.stats();
  }
}
