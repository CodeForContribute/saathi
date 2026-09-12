/**
 * A cloud conversation.
 *
 * Uses a manual tool loop rather than the SDK's beta tool_runner. The runner would
 * save a few lines, but it owns the shape of `messages`, and this design depends on
 * placing mid-conversation system messages in exact positions. Owning the loop
 * keeps that guarantee ours.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { getClient, AuthMissing } from './client.ts';
import { buildRequest, costOf, assertCloudSafe, PrivateContentLeak } from './request.ts';
import { runTool } from './tools.ts';
import { personaBlock, profileBlock, bridgeBlock, turnContext } from '../prompt.ts';
import { screen } from '../../safety/screen.ts';
import type { MemoryStore } from '../../memory/store.ts';
import type { CloudModel, StreamEvent } from '../../../shared/types.ts';

const MAX_TOOL_ROUNDS = 4;

export interface CloudSessionOpts {
  store: MemoryStore;
  model: CloudModel;
  sessionId: number;
}

export class CloudSession {
  private history: Anthropic.MessageParam[] = [];
  private readonly persona = personaBlock();
  private readonly profile = profileBlock();
  private bridgeSent = false;
  private readonly bridgeText: string;
  private readonly opts: CloudSessionOpts;

  constructor(opts: CloudSessionOpts) {
    this.opts = opts;
    this.bridgeText = bridgeBlock(opts.store.buildBridge());
  }

  /** Streams one exchange. Persists both turns as a side effect. */
  async *send(text: string, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const { store, model, sessionId } = this.opts;

    const flagged = screen(text);
    if (flagged.elevated) yield { type: 'safety', level: 'elevated' };

    store.appendTurn(sessionId, {
      role: 'user',
      text,
      safetyFlag: flagged.elevated ? 'elevated' : undefined,
    });
    this.history.push({ role: 'user', content: text });

    let reply = '';
    let costUsd = 0;
    let cacheRead = 0;
    let cacheWrite = 0;

    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        const req = buildRequest({
          model,
          persona: this.persona,
          profile: this.profile,
          history: this.history,
          turnContext: turnContext({ elevated: flagged.elevated }),
          bridge: this.bridgeSent ? undefined : this.bridgeText,
        });
        this.bridgeSent = true;

        const stream = getClient().messages.stream(req, { signal });

        let sawText = false;
        for await (const ev of stream) {
          if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
            sawText = true;
            reply += ev.delta.text;
            yield { type: 'text', delta: ev.delta.text };
          }
        }

        const final = await stream.finalMessage();
        costUsd += costOf(model, final.usage);
        cacheRead += final.usage.cache_read_input_tokens ?? 0;
        cacheWrite += final.usage.cache_creation_input_tokens ?? 0;

        // Echo the assistant turn back verbatim — content blocks, not just text —
        // so thinking and tool_use blocks survive the next request.
        this.history.push({ role: 'assistant', content: final.content });

        if (final.stop_reason !== 'tool_use') {
          if (!sawText && final.stop_reason === 'refusal') {
            yield { type: 'error', kind: 'backend', message: 'That one got declined.' };
          }
          break;
        }

        const results: Anthropic.ToolResultBlockParam[] = [];
        const provenances = [];
        for (const block of final.content) {
          if (block.type !== 'tool_use') continue;
          yield { type: 'tool', name: block.name, phase: 'start' };

          // Everything the tool can reach is provenance-tagged; assert before it
          // goes back over the wire.
          if (block.name === 'search_memory') {
            const q = (block.input as { query?: string })?.query ?? '';
            provenances.push(...store.searchTurns(q).map((h) => h.provenance));
          }
          assertCloudSafe(provenances);

          const out = runTool(store, block.name, block.input);
          results.push({ type: 'tool_result', tool_use_id: block.id, content: out });
          yield { type: 'tool', name: block.name, phase: 'done' };
        }

        // All tool results in ONE user message — splitting them trains the model
        // out of making parallel calls.
        this.history.push({ role: 'user', content: results });
      }

      if (reply.trim()) {
        store.appendTurn(sessionId, {
          role: 'assistant',
          text: reply,
          costUsd,
          safetyFlag: flagged.elevated ? 'elevated' : undefined,
        });
      }
      yield { type: 'done', costUsd, cacheRead, cacheWrite };
    } catch (err) {
      yield { type: 'error', ...classify(err) };
    }
  }
}

function classify(err: unknown): { kind: StreamEvent extends { kind: infer K } ? K : never; message: string } {
  if (err instanceof PrivateContentLeak) {
    return { kind: 'backend' as never, message: err.message };
  }
  if (err instanceof AuthMissing) {
    return { kind: 'auth' as never, message: 'No API key set. Open settings to add one.' };
  }
  const e = err as { status?: number; name?: string; message?: string };
  if (e?.name === 'AbortError') return { kind: 'network' as never, message: 'Stopped.' };
  if (e?.status === 401 || e?.status === 403) {
    return { kind: 'auth' as never, message: 'API key was rejected.' };
  }
  if (e?.status === 429) {
    return { kind: 'rate_limit' as never, message: 'Rate limited — give it a moment.' };
  }
  if (e?.status && e.status >= 500) {
    return { kind: 'backend' as never, message: 'Anthropic had a server error.' };
  }
  return { kind: 'network' as never, message: e?.message ?? 'Something went wrong.' };
}
