# Saathi

A companion that lives in the menu bar. Opens with **⌥Space**, remembers what you
told it, and pushes back when you need it to.

Phase 1: conversation + memory. Sensors, proactive check-ins and private mode come
next — see `~/.claude/plans/here-is-my-goal-intention-async-pumpkin.md`.

## Running it

```sh
npm install
npm run dev      # live-reloading dev build
npm run pack     # build dist/mac-arm64/Saathi.app
npm test         # 13 tests, including the privacy invariant
```

First launch shows a setup pane: paste an Anthropic API key from
[console.anthropic.com](https://console.anthropic.com/settings/keys). It's stored
via macOS Keychain (Electron `safeStorage`) and never written to disk in plaintext.

Your Claude Code subscription can't be used here — a separate app needs its own
API key, and it bills separately.

## Using it

| | |
|---|---|
| ⌥Space | open / hide from anywhere |
| Esc | hide |
| Enter | send · Shift+Enter for a newline |
| tray right-click | settings, quit |

## Your data

Everything lives in `~/.saathi`, which is a git repo — every change to your profile
and journal is committed, so `git log -p profile.md` shows exactly what Saathi
learned about you and when, and nothing is unrecoverable.

```
~/.saathi/
  profile.md            edit this by hand; Saathi only appends to "## Learned"
  prompts/persona.md    edit to change how it talks — no rebuild needed
  prompts/safety.md
  journal/YYYY-MM-DD.md daily summaries
  db/memory.db          every turn, full-text searchable
  db/memory-private.db  private mode only — never read in a cloud session
  secrets.bin           Keychain-encrypted API key
```

Tuning the persona is expected, not exceptional. `prompts/persona.md` is read at the
start of every conversation, so editing it and reopening the window is the whole
loop.

## How it holds together

- **`src/main/memory/open.ts`** — the privacy boundary. Cloud and private memory are
  separate SQLite files; a cloud session is handed no handle to the private one, so
  private content is unreachable rather than merely filtered out.
- **`src/main/llm/cloud/request.ts`** — the egress choke point. Every outbound
  request is built here, and it throws if anything tagged private ever reaches it.
- **`src/main/safety/screen.ts`** — runs on every message *before* the cloud/local
  branch, so private mode can't become a safety bypass. Helpline numbers live in
  `resources.json` with a `verified_on` date; the app warns when they're over 180
  days old.
- **`prompts/persona.md`** — the cached system prefix. Hinglish mirroring rules and
  six concrete anti-sycophancy mechanisms, because "be honest" as an instruction
  does nothing.

`test/isolation.test.ts` guards the privacy invariant. Don't delete it.

## Cost

Shown live in settings, summed from the database. Opus 5 runs roughly $10–20/month
at daily use; the model dropdown steps down to Sonnet 5 or Haiku 4.5 whenever you
want. Prompt caching is on — `cache_read_input_tokens` should be non-zero from the
second turn of any conversation, and if it isn't, something is busting the cache.
