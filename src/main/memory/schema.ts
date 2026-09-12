/**
 * The schema, bundled as a string rather than read from disk.
 *
 * Resolving a .sql file at runtime meant three different correct paths (dev,
 * packaged, and `electron out/main/index.js` directly) and it broke in the third.
 * Generated from schema.sql — edit that file and re-run `npm run schema`.
 */
export const SCHEMA = String.raw`-- Applied identically to memory.db and memory-private.db. The two files are the
-- privacy boundary: a cloud session never opens a handle to the private one.
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sessions (
  id            INTEGER PRIMARY KEY,
  started_at    INTEGER NOT NULL,
  ended_at      INTEGER,
  mode          TEXT NOT NULL CHECK (mode IN ('cloud','local')),
  model         TEXT NOT NULL,
  opened_by     TEXT NOT NULL CHECK (opened_by IN ('user','hotkey','nudge')),
  consolidated_at INTEGER
);

CREATE TABLE IF NOT EXISTS turns (
  id          INTEGER PRIMARY KEY,
  session_id  INTEGER NOT NULL REFERENCES sessions(id),
  seq         INTEGER NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('user','assistant')),
  text        TEXT NOT NULL,
  -- Latin transliteration of any Devanagari in \`text\`, plus consolidator-supplied
  -- English keywords. Exists because FTS5 cannot match 'maa' against 'माँ'.
  keywords    TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  safety_flag TEXT,
  tokens_in   INTEGER,
  tokens_out  INTEGER,
  cost_usd    REAL,
  UNIQUE (session_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_turns_session ON turns(session_id, seq);
CREATE INDEX IF NOT EXISTS idx_turns_created ON turns(created_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS turns_fts USING fts5(
  text, keywords,
  content = 'turns',
  content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS turns_ai AFTER INSERT ON turns BEGIN
  INSERT INTO turns_fts(rowid, text, keywords) VALUES (new.id, new.text, new.keywords);
END;
CREATE TRIGGER IF NOT EXISTS turns_ad AFTER DELETE ON turns BEGIN
  INSERT INTO turns_fts(turns_fts, rowid, text, keywords)
    VALUES ('delete', old.id, old.text, old.keywords);
END;
CREATE TRIGGER IF NOT EXISTS turns_au AFTER UPDATE ON turns BEGIN
  INSERT INTO turns_fts(turns_fts, rowid, text, keywords)
    VALUES ('delete', old.id, old.text, old.keywords);
  INSERT INTO turns_fts(rowid, text, keywords) VALUES (new.id, new.text, new.keywords);
END;

CREATE TABLE IF NOT EXISTS session_summaries (
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id),
  day        TEXT NOT NULL,
  summary    TEXT NOT NULL,
  mood       TEXT,
  unresolved TEXT,
  topics     TEXT
);
CREATE INDEX IF NOT EXISTS idx_summaries_day ON session_summaries(day DESC);

CREATE TABLE IF NOT EXISTS commitments (
  id             INTEGER PRIMARY KEY,
  session_id     INTEGER REFERENCES sessions(id),
  what           TEXT NOT NULL,
  due_at         INTEGER,
  status         TEXT NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open','done','dropped','stale')),
  created_at     INTEGER NOT NULL,
  resolved_at    INTEGER,
  last_nudged_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_commit_open ON commitments(status, due_at);

-- Audit trail for what the consolidator wanted to add to profile.md.
CREATE TABLE IF NOT EXISTS profile_patches (
  id         INTEGER PRIMARY KEY,
  session_id INTEGER REFERENCES sessions(id),
  op         TEXT NOT NULL CHECK (op IN ('add','update','remove')),
  section    TEXT,
  text       TEXT NOT NULL,
  confidence REAL,
  applied    INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
`;
