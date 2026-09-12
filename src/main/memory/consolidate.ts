/**
 * After a conversation ends, work out what is worth keeping. Runs on Sonnet — this
 * is a background summarisation job, not a conversation, and it runs after every
 * session, so the cheaper model is the right call.
 */
import { writeFileSync, readFileSync, existsSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getClient } from '../llm/cloud/client.ts';
import { paths } from '../config/paths.ts';
import { prompt } from '../llm/prompt.ts';
import type { MemoryStore } from './store.ts';
import type { Turn } from '../../shared/types.ts';

const exec = promisify(execFile);

interface Consolidation {
  day_summary: string;
  mood?: string;
  unresolved?: string | null;
  commitments?: string[];
  profile_patches?: string[];
  keywords?: string[];
}

const SCHEMA = {
  type: 'object',
  properties: {
    day_summary: { type: 'string' },
    mood: { type: 'string' },
    unresolved: { type: ['string', 'null'] },
    commitments: { type: 'array', items: { type: 'string' } },
    profile_patches: { type: 'array', items: { type: 'string' } },
    keywords: { type: 'array', items: { type: 'string' } },
  },
  required: ['day_summary'],
  additionalProperties: false,
} as const;


export async function consolidate(
  store: MemoryStore,
  sessionId: number,
  turns: Turn[],
): Promise<void> {
  // Never mine a conversation that tripped the safety screen for durable facts.
  const flagged = turns.some((t) => t.safetyFlag === 'elevated');

  const transcript = turns
    .map((t) => `${t.role === 'user' ? 'Raushan' : 'Saathi'}: ${t.text}`)
    .join('\n');

  const res = await getClient().messages.create({
    model: 'claude-sonnet-5',
    max_tokens: 2000,
    system: prompt('consolidate.md'),
    output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: transcript }],
  } as never);

  const text = (res as { content: Array<{ type: string; text?: string }> }).content
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('');

  let parsed: Consolidation;
  try {
    parsed = JSON.parse(text) as Consolidation;
  } catch {
    return; // A malformed summary is not worth crashing a session over.
  }

  store.saveSummary({
    sessionId,
    summary: parsed.day_summary,
    mood: parsed.mood,
    unresolved: parsed.unresolved ?? undefined,
    topics: parsed.keywords,
  });

  if (!flagged) {
    for (const c of parsed.commitments ?? []) store.addCommitment(sessionId, c);
    if (parsed.profile_patches?.length) appendProfile(parsed.profile_patches);
  }

  writeJournal(parsed);
  await commit(`session ${sessionId}`);
}

/**
 * Learned facts are appended under their own heading and never overwrite what the
 * user wrote by hand.
 */
function appendProfile(patches: string[]): void {
  const today = new Date().toISOString().slice(0, 10);
  const existing = existsSync(paths.profile) ? readFileSync(paths.profile, 'utf8') : '';
  const body = patches.map((p) => `- ${p} _(${today})_`).join('\n');

  if (existing.includes('## Learned')) {
    writeFileSync(paths.profile, `${existing.trimEnd()}\n${body}\n`);
  } else {
    writeFileSync(paths.profile, `${existing.trimEnd()}\n\n## Learned\n\n${body}\n`);
  }
}

function writeJournal(c: Consolidation): void {
  const day = new Date().toISOString().slice(0, 10);
  const file = join(paths.journal, `${day}.md`);
  const entry =
    `\n## ${new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}\n\n` +
    `${c.day_summary}\n` +
    (c.mood ? `\n_Mood: ${c.mood}_\n` : '') +
    (c.unresolved ? `\n**Open:** ${c.unresolved}\n` : '');

  if (existsSync(file)) appendFileSync(file, entry);
  else writeFileSync(file, `# ${day}\n${entry}`);
}

/** ~/.saathi is a git repo so "it invented something about me" is recoverable. */
async function commit(message: string): Promise<void> {
  try {
    await exec('git', ['-C', paths.root, 'add', '-A']);
    await exec('git', ['-C', paths.root, '-c', 'user.name=Saathi',
       '-c', 'user.email=saathi@localhost', 'commit', '-m', message, '--no-gpg-sign']);
  } catch {
    // Nothing to commit, or git unavailable. Not worth surfacing.
  }
}
