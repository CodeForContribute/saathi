/**
 * Reads and writes over the handles `openHandles` granted for this session's mode.
 * Every value that leaves here carries provenance, which the cloud request builder
 * asserts on as a second line of defence.
 */
import type { DatabaseSync } from 'node:sqlite';
import { openHandles, type MemoryHandles } from './open.ts';
import { buildKeywords } from './translit.ts';
import type { Mode, Turn } from '../../shared/types.ts';

export type Provenance = { db: 'cloud' | 'private' };

export interface MemoryHit {
  turnId: number;
  sessionId: number;
  day: string;
  role: 'user' | 'assistant';
  snippet: string;
  createdAt: number;
  provenance: Provenance;
}

export interface SessionSummary {
  sessionId: number;
  day: string;
  summary: string;
  mood?: string;
  unresolved?: string;
  provenance: Provenance;
}

export interface Commitment {
  id: number;
  what: string;
  dueAt?: number;
  createdAt: number;
  provenance: Provenance;
}

/** Assembled at session start so a fresh window already knows where things stood. */
export interface Bridge {
  recentSummaries: SessionSummary[];
  openCommitments: Commitment[];
  unresolvedThreads: string[];
  /** Verbatim tail of the previous session, when it was recent enough to matter. */
  lastExchange: Turn[];
  lastSessionEndedAt?: number;
}

const dayOf = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * FTS5 MATCH is a query language, not a literal, so user text is tokenised and
 * quoted rather than passed through — a stray `"` or `*` would otherwise throw.
 *
 * Tokens of three characters or more get prefix matching. That is what makes
 * "maa" find the transliterated "maan" of माँ, and it matches how you'd expect
 * search over your own conversations to behave.
 */
function toMatchQuery(raw: string): string | undefined {
  const tokens = raw
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1)
    .slice(0, 12);
  if (!tokens.length) return undefined;
  return tokens
    .map((t) => {
      const safe = t.replace(/"/g, '');
      return safe.length >= 3 ? `"${safe}"*` : `"${safe}"`;
    })
    .join(' OR ');
}

export class MemoryStore {
  readonly mode: Mode;
  private readonly handles: MemoryHandles;

  constructor(mode: Mode) {
    this.mode = mode;
    this.handles = openHandles(mode);
  }

  /** Every database this store can see, tagged for provenance. */
  private get sources(): Array<{ db: DatabaseSync; prov: Provenance }> {
    const out: Array<{ db: DatabaseSync; prov: Provenance }> = [
      { db: this.handles.cloud, prov: { db: 'cloud' } },
    ];
    if (this.handles.private) out.push({ db: this.handles.private, prov: { db: 'private' } });
    return out;
  }

  /** Exposed so the isolation test can assert a cloud store has no private handle. */
  get hasPrivateHandle(): boolean {
    return this.handles.private !== undefined;
  }

  // ---- writes (always to the database matching this session's mode) ----

  private get writeDb(): DatabaseSync {
    return this.mode === 'local' ? this.handles.private! : this.handles.cloud;
  }

  startSession(model: string, openedBy: 'user' | 'hotkey' | 'nudge'): number {
    const r = this.writeDb
      .prepare(
        `INSERT INTO sessions (started_at, mode, model, opened_by)
         VALUES (?, ?, ?, ?) RETURNING id`,
      )
      .get(Date.now(), this.mode, model, openedBy) as { id: number };
    return r.id;
  }

  appendTurn(
    sessionId: number,
    t: { role: 'user' | 'assistant'; text: string; safetyFlag?: string;
         tokensIn?: number; tokensOut?: number; costUsd?: number },
  ): void {
    const seq = (
      this.writeDb
        .prepare(`SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM turns WHERE session_id = ?`)
        .get(sessionId) as { next: number }
    ).next;

    this.writeDb
      .prepare(
        `INSERT INTO turns
           (session_id, seq, role, text, keywords, created_at, safety_flag,
            tokens_in, tokens_out, cost_usd)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        sessionId, seq, t.role, t.text, buildKeywords(t.text), Date.now(),
        t.safetyFlag ?? null, t.tokensIn ?? null, t.tokensOut ?? null, t.costUsd ?? null,
      );
  }

  endSession(sessionId: number): void {
    this.writeDb.prepare(`UPDATE sessions SET ended_at = ? WHERE id = ?`)
      .run(Date.now(), sessionId);
  }

  saveSummary(s: {
    sessionId: number; summary: string; mood?: string;
    unresolved?: string; topics?: string[];
  }): void {
    this.writeDb
      .prepare(
        `INSERT INTO session_summaries (session_id, day, summary, mood, unresolved, topics)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           summary = excluded.summary, mood = excluded.mood,
           unresolved = excluded.unresolved, topics = excluded.topics`,
      )
      .run(
        s.sessionId, dayOf(Date.now()), s.summary, s.mood ?? null,
        s.unresolved ?? null, s.topics ? JSON.stringify(s.topics) : null,
      );
    this.writeDb.prepare(`UPDATE sessions SET consolidated_at = ? WHERE id = ?`)
      .run(Date.now(), s.sessionId);
  }

  addCommitment(sessionId: number, what: string, dueAt?: number): void {
    this.writeDb
      .prepare(
        `INSERT INTO commitments (session_id, what, due_at, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(sessionId, what, dueAt ?? null, Date.now());
  }

  // ---- reads (fan out across every visible source) ----

  searchTurns(query: string, limit = 8): MemoryHit[] {
    const match = toMatchQuery(query);
    if (!match) return [];

    const hits: MemoryHit[] = [];
    for (const { db, prov } of this.sources) {
      const rows = db
        .prepare(
          `SELECT t.id, t.session_id, t.role, t.text, t.created_at, bm25(turns_fts) AS score
             FROM turns_fts
             JOIN turns t ON t.id = turns_fts.rowid
            WHERE turns_fts MATCH ?
            ORDER BY score
            LIMIT ?`,
        )
        .all(match, limit) as Array<{
          id: number; session_id: number; role: string; text: string;
          created_at: number; score: number;
        }>;

      for (const r of rows) {
        hits.push({
          turnId: r.id,
          sessionId: r.session_id,
          day: dayOf(r.created_at),
          role: r.role as 'user' | 'assistant',
          snippet: r.text.length > 400 ? `${r.text.slice(0, 400)}…` : r.text,
          createdAt: r.created_at,
          provenance: prov,
        });
      }
    }
    return hits.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }

  recentSummaries(n = 3): SessionSummary[] {
    const out: SessionSummary[] = [];
    for (const { db, prov } of this.sources) {
      const rows = db
        .prepare(
          `SELECT s.session_id, s.day, s.summary, s.mood, s.unresolved
             FROM session_summaries s
             JOIN sessions ss ON ss.id = s.session_id
            ORDER BY ss.started_at DESC LIMIT ?`,
        )
        .all(n) as Array<{
          session_id: number; day: string; summary: string;
          mood: string | null; unresolved: string | null;
        }>;
      for (const r of rows) {
        out.push({
          sessionId: r.session_id, day: r.day, summary: r.summary,
          mood: r.mood ?? undefined, unresolved: r.unresolved ?? undefined,
          provenance: prov,
        });
      }
    }
    return out.slice(0, n);
  }

  openCommitments(): Commitment[] {
    const out: Commitment[] = [];
    for (const { db, prov } of this.sources) {
      const rows = db
        .prepare(
          `SELECT id, what, due_at, created_at FROM commitments
            WHERE status = 'open' ORDER BY COALESCE(due_at, created_at) ASC LIMIT 20`,
        )
        .all() as Array<{ id: number; what: string; due_at: number | null; created_at: number }>;
      for (const r of rows) {
        out.push({
          id: r.id, what: r.what, dueAt: r.due_at ?? undefined,
          createdAt: r.created_at, provenance: prov,
        });
      }
    }
    return out;
  }

  /** Journal-style read over stored day summaries, inclusive of both bounds. */
  readJournal(from: string, to: string): SessionSummary[] {
    const out: SessionSummary[] = [];
    for (const { db, prov } of this.sources) {
      const rows = db
        .prepare(
          `SELECT session_id, day, summary, mood, unresolved FROM session_summaries
            WHERE day BETWEEN ? AND ? ORDER BY day DESC LIMIT 60`,
        )
        .all(from, to) as Array<{
          session_id: number; day: string; summary: string;
          mood: string | null; unresolved: string | null;
        }>;
      for (const r of rows) {
        out.push({
          sessionId: r.session_id, day: r.day, summary: r.summary,
          mood: r.mood ?? undefined, unresolved: r.unresolved ?? undefined,
          provenance: prov,
        });
      }
    }
    return out;
  }

  transcript(sessionId: number): Turn[] {
    for (const { db } of this.sources) {
      const rows = db
        .prepare(
          `SELECT role, text, created_at, safety_flag FROM turns
            WHERE session_id = ? ORDER BY seq ASC`,
        )
        .all(sessionId) as Array<{
          role: string; text: string; created_at: number; safety_flag: string | null;
        }>;
      if (rows.length) {
        return rows.map((r) => ({
          role: r.role as 'user' | 'assistant',
          text: r.text,
          createdAt: r.created_at,
          safetyFlag: r.safety_flag === 'elevated' ? ('elevated' as const) : undefined,
        }));
      }
    }
    return [];
  }

  buildBridge(): Bridge {
    const recentSummaries = this.recentSummaries(3);
    const openCommitments = this.openCommitments();
    const unresolvedThreads = recentSummaries
      .map((s) => s.unresolved)
      .filter((u): u is string => Boolean(u));

    // The verbatim tail of the last conversation does more for "picking up where
    // we left off" than any summary does — but only while it's still recent.
    let lastExchange: Turn[] = [];
    let lastSessionEndedAt: number | undefined;
    const prev = this.writeDb
      .prepare(
        `SELECT id, ended_at FROM sessions
          WHERE ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 1`,
      )
      .get() as { id: number; ended_at: number } | undefined;

    if (prev) {
      lastSessionEndedAt = prev.ended_at;
      const withinTwoDays = Date.now() - prev.ended_at < 48 * 60 * 60 * 1000;
      if (withinTwoDays) lastExchange = this.transcript(prev.id).slice(-4);
    }

    return {
      recentSummaries, openCommitments, unresolvedThreads,
      lastExchange, lastSessionEndedAt,
    };
  }

  stats(): { turns: number; spendUsd: number; spendUsdToday: number } {
    const today = dayOf(Date.now());
    const startOfDay = new Date(`${today}T00:00:00`).getTime();
    const row = this.handles.cloud
      .prepare(
        `SELECT COUNT(*) AS turns,
                COALESCE(SUM(cost_usd), 0) AS spend,
                COALESCE(SUM(CASE WHEN created_at >= ? THEN cost_usd ELSE 0 END), 0) AS today
           FROM turns`,
      )
      .get(startOfDay) as { turns: number; spend: number; today: number };
    return { turns: row.turns, spendUsd: row.spend, spendUsdToday: row.today };
  }
}
