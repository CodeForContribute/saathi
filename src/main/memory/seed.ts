/**
 * First-run setup: a starting profile so the first conversation isn't cold, and a
 * git repo around the data directory so every later change to it is recoverable.
 */
import { writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { paths } from '../config/paths.ts';
import { PROMPT_DEFAULTS } from '../llm/prompt.ts';
import { mkdirSync } from 'node:fs';

const SEED_PROFILE = `# About me

_This file is yours. Edit it freely — Saathi reads it at the start of every
conversation, and only ever appends to the "Learned" section at the bottom._

## Basics

- Where you live and what you do.

## What I'm building

- Projects you'd like Saathi to know about and ask after.

## People

- The people who matter, and anything Saathi should know about how you talk to them.

## How I talk

- Languages and registers you use, and with whom.

## Learned

_Saathi appends here as it gets to know you. Dated, so you can see what came from
where — and \`git log -p profile.md\` shows every change._
`;

export function seedIfEmpty(): void {
  // Editable copies of the prompts. These win over the bundled defaults, so the
  // persona can be tuned by hand — which is expected, often.
  mkdirSync(paths.prompts, { recursive: true, mode: 0o700 });
  for (const [name, body] of Object.entries(PROMPT_DEFAULTS)) {
    const target = join(paths.prompts, name);
    if (!existsSync(target)) writeFileSync(target, body, { mode: 0o600 });
  }

  if (!existsSync(paths.profile)) {
    writeFileSync(paths.profile, SEED_PROFILE, { mode: 0o600 });
  }

  if (!existsSync(join(paths.root, '.git'))) {
    try {
      execFileSync('git', ['-C', paths.root, 'init', '-q']);
      writeFileSync(join(paths.root, '.gitignore'), 'secrets.bin\n*.db-wal\n*.db-shm\n');
      execFileSync('git', ['-C', paths.root, 'add', '-A']);
      execFileSync('git', ['-C', paths.root, '-c', 'user.name=Saathi',
       '-c', 'user.email=saathi@localhost', 'commit', '-q', '-m', 'seed', '--no-gpg-sign']);
    } catch {
      // git missing or misconfigured — the app works fine without the audit trail.
    }
  }
}
