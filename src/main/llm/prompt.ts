/**
 * System-prompt assembly.
 *
 * Defaults are inlined at build time (`?raw`), so there is no runtime path to get
 * wrong. On first run those defaults are also written to ~/.saathi/prompts/, and
 * anything found there wins — so the persona can be tuned without a rebuild, which
 * is the whole point of keeping it in a file.
 *
 * Split into two cached blocks so editing profile.md still hits cache on persona.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { paths } from '../config/paths.ts';
import { resources } from '../safety/screen.ts';
import type { Bridge } from '../memory/store.ts';

import personaDefault from '../../../prompts/persona.md?raw';
import safetyDefault from '../../../prompts/safety.md?raw';
import consolidateDefault from '../../../prompts/consolidate.md?raw';

export const PROMPT_DEFAULTS: Record<string, string> = {
  'persona.md': personaDefault,
  'safety.md': safetyDefault,
  'consolidate.md': consolidateDefault,
};

/** Disk override if the user has edited it, otherwise the bundled default. */
export function prompt(name: keyof typeof PROMPT_DEFAULTS | string): string {
  const override = join(paths.prompts, name);
  if (existsSync(override)) {
    try { return readFileSync(override, 'utf8'); } catch { /* fall through */ }
  }
  const bundled = PROMPT_DEFAULTS[name];
  if (bundled === undefined) throw new Error(`unknown prompt: ${name}`);
  return bundled;
}

export function personaBlock(): string {
  return `${prompt('persona.md')}\n\n${prompt('safety.md')}`;
}

export function profileBlock(): string {
  const profile = existsSync(paths.profile)
    ? readFileSync(paths.profile, 'utf8')
    : '(No profile written yet. You are just getting to know him.)';
  return `# What you know about him\n\n${profile}`;
}

/**
 * The bridge — what happened last time. This changes daily, so it must live in
 * `messages`, never in the cached system prefix.
 */
export function bridgeBlock(b: Bridge): string {
  const lines: string[] = [];

  if (b.recentSummaries.length) {
    lines.push('Recent conversations:');
    for (const s of b.recentSummaries) {
      lines.push(`- ${s.day}: ${s.summary}${s.mood ? ` (he seemed ${s.mood})` : ''}`);
    }
  }

  if (b.unresolvedThreads.length) {
    lines.push('', 'Left hanging:');
    for (const u of b.unresolvedThreads) lines.push(`- ${u}`);
  }

  if (b.openCommitments.length) {
    lines.push('', 'Things he said he would do:');
    for (const c of b.openCommitments) {
      const when = c.dueAt ? ` (by ${new Date(c.dueAt).toDateString()})` : '';
      lines.push(`- ${c.what}${when}`);
    }
  }

  if (b.lastExchange.length) {
    lines.push('', 'The end of your last conversation, verbatim:');
    for (const t of b.lastExchange) {
      lines.push(`${t.role === 'user' ? 'He' : 'You'}: ${t.text}`);
    }
  }

  if (!lines.length) return 'This is your first conversation with him.';

  lines.push('', 'Anything older than this: use the search_memory tool.');
  return lines.join('\n');
}

/** Volatile per-turn context: the clock, and whether the resource strip is up. */
export function turnContext(opts: { elevated: boolean }): string {
  const now = new Date();
  const parts = [
    `Right now it is ${now.toLocaleString('en-IN', {
      weekday: 'long', hour: 'numeric', minute: '2-digit',
      day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata',
    })} in Bangalore.`,
  ];

  const hour = Number(
    now.toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }),
  );
  if (hour >= 0 && hour < 5) {
    parts.push('It is the middle of the night. Worth noticing, not worth lecturing about.');
  }

  if (opts.elevated) {
    const shown = resources()
      .filter((r) => r.primary)
      .map((r) => `${r.name} ${r.numbers[0]}`)
      .join(', ');
    parts.push(
      `He may be in a bad place. The resource strip is visible on screen right now (${shown}), ` +
        `so you do not need to recite numbers. Follow the guidance in your safety section: ` +
        `stay in the conversation, ask directly, do not change register.`,
    );
  }

  return parts.join(' ');
}
