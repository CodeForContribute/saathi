/**
 * THESE TESTS GUARD THE PRIVACY INVARIANT. DO NOT DELETE THEM.
 *
 * Saathi promises that anything said in private mode never reaches Anthropic.
 * That promise is structural — a cloud session is handed no database handle to the
 * private store — and these tests are what stop a refactor from quietly turning it
 * back into a filter that someone can forget to apply.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'saathi-test-'));
process.env.SAATHI_ROOT = root;

const { ensureDirs } = await import('../src/main/config/paths.ts');
const { MemoryStore } = await import('../src/main/memory/store.ts');
const { closeHandles } = await import('../src/main/memory/open.ts');
const { assertCloudSafe, PrivateContentLeak } =
  await import('../src/main/llm/cloud/request.ts');

const CANARY = 'zxqvtheembarrassingthingnobodyelseknows';

before(() => {
  ensureDirs();
  // Say something in private mode.
  const priv = new MemoryStore('local');
  const s = priv.startSession('local-model', 'user');
  priv.appendTurn(s, { role: 'user', text: `I have never told anyone ${CANARY}` });
  priv.endSession(s);

  // And something ordinary in cloud mode.
  const cloud = new MemoryStore('cloud');
  const c = cloud.startSession('claude-opus-5', 'user');
  cloud.appendTurn(c, { role: 'user', text: 'the deploy finally worked today' });
  cloud.endSession(c);
});

after(() => {
  closeHandles();
  rmSync(root, { recursive: true, force: true });
});

test('a cloud store holds no handle to the private database', () => {
  assert.equal(new MemoryStore('cloud').hasPrivateHandle, false);
});

test('a local store can see both databases', () => {
  assert.equal(new MemoryStore('local').hasPrivateHandle, true);
});

test('cloud-mode search cannot find private content', () => {
  const hits = new MemoryStore('cloud').searchTurns(CANARY);
  assert.deepEqual(hits, [], 'private content surfaced in a cloud search');
});

test('cloud-mode search still finds cloud content', () => {
  const hits = new MemoryStore('cloud').searchTurns('deploy');
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.provenance.db, 'cloud');
});

test('private mode can read its own content and cloud content', () => {
  const priv = new MemoryStore('local');
  assert.equal(priv.searchTurns(CANARY).length, 1, 'private mode lost its own memory');
  assert.equal(priv.searchTurns('deploy').length, 1, 'private mode lost cloud memory');
});

test('nothing a cloud store returns is ever tagged private', () => {
  const cloud = new MemoryStore('cloud');
  const everything = [
    ...cloud.searchTurns('the'),
    ...cloud.recentSummaries(10),
    ...cloud.openCommitments(),
    ...cloud.readJournal('2000-01-01', '2100-01-01'),
  ];
  for (const item of everything) {
    assert.equal(item.provenance.db, 'cloud');
  }
});

test('the egress assertion fails closed on private provenance', () => {
  assert.doesNotThrow(() => assertCloudSafe([{ db: 'cloud' }, { db: 'cloud' }]));
  assert.throws(
    () => assertCloudSafe([{ db: 'cloud' }, { db: 'private' }]),
    PrivateContentLeak,
    'a private-tagged block was allowed into a cloud request',
  );
});
