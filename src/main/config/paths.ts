/**
 * The only module that resolves filesystem locations. Everything else asks here,
 * so the data root can move without a hunt through the codebase.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, existsSync } from 'node:fs';

/** Data lives outside the app bundle so a reinstall never touches it. */
/** Overridable so tests can run against a throwaway directory. */
export const ROOT = process.env.SAATHI_ROOT ?? join(homedir(), '.saathi');

export const paths = {
  root: ROOT,
  db: join(ROOT, 'db'),
  memoryDb: join(ROOT, 'db', 'memory.db'),
  privateDb: join(ROOT, 'db', 'memory-private.db'),
  contextDb: join(ROOT, 'db', 'context.db'),
  profile: join(ROOT, 'profile.md'),
  privateProfile: join(ROOT, 'profile.private.md'),
  journal: join(ROOT, 'journal'),
  privateJournal: join(ROOT, 'journal-private'),
  /** User overrides for prompts — edit these without rebuilding. */
  prompts: join(ROOT, 'prompts'),
  secrets: join(ROOT, 'secrets.bin'),
  settings: join(ROOT, 'settings.json'),
  logs: join(ROOT, 'logs'),
};

export function ensureDirs(): void {
  for (const dir of [paths.root, paths.db, paths.journal, paths.privateJournal, paths.logs]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}
