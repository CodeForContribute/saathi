/**
 * THE EGRESS CHOKE POINT.
 *
 * Every request that leaves this machine for Anthropic is built here. Two jobs:
 *
 *  1. Lay out the prompt so caching actually works (see below).
 *  2. Fail closed if anything tagged as private-mode content ever reaches a cloud
 *     request. In a correct build this can't happen — a cloud session holds no
 *     handle to the private database — so a throw here means an upstream bug, and
 *     crashing is the right response.
 *
 * Cache layout, in render order (tools -> system -> messages):
 *   - tools:  frozen, name-sorted (see tools.ts)
 *   - system: [persona][profile], each with a 5m ephemeral breakpoint. Two
 *             breakpoints so editing profile.md still hits cache on persona.
 *   - messages: everything volatile. The bridge and per-turn context go here as
 *             mid-conversation system messages, never in the cached prefix.
 *
 * ttl is 5m, not 1h: a 1h write costs 2x and needs 3 reads to break even, while 5m
 * costs 1.25x and breaks even at 2. Cache reads refresh the timer for free, so
 * within a live conversation a 5m entry stays warm indefinitely.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Provenance } from '../../memory/store.ts';
import { TOOLS } from './tools.ts';
import type { CloudModel } from '../../../shared/types.ts';

export interface BuildArgs {
  model: CloudModel;
  persona: string;
  profile: string;
  /** Session history, already in API shape. */
  history: Anthropic.MessageParam[];
  /** One-shot context for this turn (clock, safety strip state). */
  turnContext: string;
  /** Session-opening context; only present on the first turn. */
  bridge?: string;
  maxTokens?: number;
}

export class PrivateContentLeak extends Error {
  constructor(detail: string) {
    super(`Refusing to send private-mode content to the cloud: ${detail}`);
    this.name = 'PrivateContentLeak';
  }
}

/** Called with the provenance of every memory value folded into a request. */
export function assertCloudSafe(provenances: Provenance[]): void {
  const bad = provenances.find((p) => p.db === 'private');
  if (bad) throw new PrivateContentLeak('a memory hit originated in memory-private.db');
}

export function buildRequest(a: BuildArgs): Anthropic.MessageCreateParams {
  const messages: Anthropic.MessageParam[] = [...a.history];

  // A mid-conversation system message cannot be messages[0], must follow a user
  // turn, and must be last or followed by an assistant turn. At session start the
  // history is just the first user message, so appending here satisfies all three.
  const last = messages[messages.length - 1];
  if (last?.role === 'user') {
    const text = a.bridge ? `${a.bridge}\n\n${a.turnContext}` : a.turnContext;
    messages.push({ role: 'system', content: text } as unknown as Anthropic.MessageParam);
  }

  return {
    model: a.model,
    max_tokens: a.maxTokens ?? 2048,
    // Conversation, not reasoning. Low effort keeps replies fast and short, which
    // is what the persona asks for anyway.
    output_config: { effort: 'low' },
    system: [
      { type: 'text', text: a.persona, cache_control: { type: 'ephemeral', ttl: '5m' } },
      { type: 'text', text: a.profile, cache_control: { type: 'ephemeral', ttl: '5m' } },
    ],
    tools: TOOLS,
    messages,
  } as Anthropic.MessageCreateParams;
}

/** USD per million tokens: [input, output, cacheWrite(5m), cacheRead]. */
const PRICING: Record<CloudModel, [number, number, number, number]> = {
  'claude-opus-5': [5, 25, 6.25, 0.5],
  'claude-sonnet-5': [2, 10, 2.5, 0.2],
  'claude-haiku-4-5': [1, 5, 1.25, 0.1],
};

export function costOf(model: CloudModel, u: Anthropic.Usage): number {
  const [inp, out, cw, cr] = PRICING[model];
  const M = 1_000_000;
  return (
    ((u.input_tokens ?? 0) * inp +
      (u.output_tokens ?? 0) * out +
      (u.cache_creation_input_tokens ?? 0) * cw +
      (u.cache_read_input_tokens ?? 0) * cr) /
    M
  );
}
