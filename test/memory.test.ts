/** Memory round-trip: the thing that makes it feel like it knows you. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'saathi-mem-'));
process.env.SAATHI_ROOT = root;

const { ensureDirs } = await import('../src/main/config/paths.ts');
const { MemoryStore } = await import('../src/main/memory/store.ts');
const { closeHandles } = await import('../src/main/memory/open.ts');
const { transliterate, buildKeywords } = await import('../src/main/memory/translit.ts');

before(() => ensureDirs());
after(() => {
  closeHandles();
  rmSync(root, { recursive: true, force: true });
});

test('a turn can be recalled by full-text search after the session ends', () => {
  const store = new MemoryStore('cloud');
  const s = store.startSession('claude-opus-5', 'user');
  store.appendTurn(s, { role: 'user', text: 'the bookshelf landing page got zero signups' });
  store.endSession(s);

  const hits = new MemoryStore('cloud').searchTurns('signups');
  assert.equal(hits.length, 1);
  assert.match(hits[0]!.snippet, /bookshelf/);
});

test('Devanagari is findable by its roman form', () => {
  const store = new MemoryStore('cloud');
  const s = store.startSession('claude-opus-5', 'user');
  // This is the case that matters: he writes about his mother in Devanagari and
  // later asks about it in roman Hinglish.
  store.appendTurn(s, { role: 'user', text: 'आज माँ से बात नहीं हुई' });
  store.endSession(s);

  const hits = new MemoryStore('cloud').searchTurns('maa');
  assert.equal(hits.length, 1, 'roman query did not match Devanagari content');
});

test('transliteration handles matras, virama and the inherent vowel', () => {
  assert.equal(transliterate('माँ'), 'maan');
  assert.equal(transliterate('फोन'), 'phona');
  assert.equal(transliterate('बात'), 'baata');
  // Latin passes through untouched.
  assert.equal(transliterate('hello 123'), 'hello 123');
});

test('keywords are empty for pure-Latin text', () => {
  assert.equal(buildKeywords('just english here'), '');
  assert.notEqual(buildKeywords('माँ'), '');
});

test('the bridge carries the tail of a recent conversation', () => {
  const store = new MemoryStore('cloud');
  const s = store.startSession('claude-opus-5', 'user');
  store.appendTurn(s, { role: 'user', text: 'feeling low about the pitch' });
  store.appendTurn(s, { role: 'assistant', text: 'what happened in there?' });
  store.saveSummary({ sessionId: s, summary: 'Pitch went badly.', unresolved: 'How the pitch went' });
  store.endSession(s);

  const bridge = new MemoryStore('cloud').buildBridge();
  assert.equal(bridge.lastExchange.length, 2);
  assert.match(bridge.recentSummaries[0]!.summary, /Pitch/);
  assert.deepEqual(bridge.unresolvedThreads, ['How the pitch went']);
});

test('commitments come back while open', () => {
  const store = new MemoryStore('cloud');
  const s = store.startSession('claude-opus-5', 'user');
  store.addCommitment(s, 'call mom this week');
  assert.equal(
    store.openCommitments().some((c) => c.what === 'call mom this week'),
    true,
  );
});
