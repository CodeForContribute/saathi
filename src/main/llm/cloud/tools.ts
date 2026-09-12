/**
 * Tool definitions. Frozen and name-sorted: `tools` renders before `system` in the
 * cached prefix, so a reordered array is a silent cache miss on every request.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { MemoryStore } from '../../memory/store.ts';

export const TOOLS: Anthropic.Tool[] = [
  {
    name: 'read_journal',
    description:
      'Read day-by-day summaries of past conversations between two dates. Use when he ' +
      'asks about a stretch of time ("how was last week for me?") rather than a topic.',
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start date, YYYY-MM-DD' },
        to: { type: 'string', description: 'End date, YYYY-MM-DD' },
      },
      required: ['from', 'to'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'recall_commitments',
    description:
      'List things he previously said he would do that are still open. Use before ' +
      'asking how something went, or when he seems to be avoiding something.',
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: 'search_memory',
    description:
      'Full-text search across everything the two of you have ever said. Use when he ' +
      'refers to something from the past, or when you want to check whether he has ' +
      'told you about something before. Hindi written in Devanagari is also indexed ' +
      'in roman form, so either script works.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search terms' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    strict: true,
  },
];

/** Runs a tool call against the session's store. Errors come back as text, not throws. */
export function runTool(store: MemoryStore, name: string, input: unknown): string {
  try {
    const arg = (input ?? {}) as Record<string, unknown>;

    if (name === 'search_memory') {
      const hits = store.searchTurns(String(arg.query ?? ''));
      if (!hits.length) return 'No matches.';
      return hits
        .map((h) => `[${h.day}] ${h.role === 'user' ? 'He' : 'You'}: ${h.snippet}`)
        .join('\n');
    }

    if (name === 'read_journal') {
      const entries = store.readJournal(String(arg.from ?? ''), String(arg.to ?? ''));
      if (!entries.length) return 'Nothing recorded in that range.';
      return entries
        .map((e) => `${e.day}: ${e.summary}${e.mood ? ` (${e.mood})` : ''}`)
        .join('\n');
    }

    if (name === 'recall_commitments') {
      const open = store.openCommitments();
      if (!open.length) return 'Nothing open.';
      return open
        .map((c) => {
          const age = Math.floor((Date.now() - c.createdAt) / 86_400_000);
          return `- ${c.what} (said ${age === 0 ? 'today' : `${age}d ago`})`;
        })
        .join('\n');
    }

    return `Unknown tool: ${name}`;
  } catch (err) {
    return `Tool failed: ${err instanceof Error ? err.message : String(err)}`;
  }
}
