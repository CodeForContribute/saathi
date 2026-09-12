/**
 * Anthropic client construction and auth resolution, isolated so swapping the
 * credential source later is a one-line change.
 */
import Anthropic from '@anthropic-ai/sdk';
import { getApiKey } from '../../config/secrets.ts';

let client: Anthropic | undefined;
let keyUsed: string | undefined;

export function getClient(): Anthropic {
  const key = getApiKey();
  if (!key) throw new AuthMissing();
  // Rebuild if the key changed (user pasted a new one in settings).
  if (!client || keyUsed !== key) {
    client = new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 });
    keyUsed = key;
  }
  return client;
}

export class AuthMissing extends Error {
  constructor() {
    super('No Anthropic API key configured.');
    this.name = 'AuthMissing';
  }
}

export function hasApiKey(): boolean {
  return Boolean(getApiKey());
}

/** One cheap call to prove the key works, used by the settings pane. */
export async function verifyKey(): Promise<{ ok: boolean; error?: string }> {
  try {
    await getClient().messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 1,
      messages: [{ role: 'user', content: 'hi' }],
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
