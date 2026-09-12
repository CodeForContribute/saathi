/**
 * API key storage. Uses Electron's safeStorage, which is Keychain-backed on macOS,
 * so there is no native module to rebuild and the key never sits in plaintext.
 */
import { safeStorage } from 'electron';
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { paths } from './paths.ts';

type Vault = { anthropicApiKey?: string; gmailAppPassword?: string };

function read(): Vault {
  if (!existsSync(paths.secrets)) return {};
  try {
    const blob = readFileSync(paths.secrets);
    return JSON.parse(safeStorage.decryptString(blob)) as Vault;
  } catch {
    // A corrupt or foreign-keychain vault is not recoverable; treat as empty
    // rather than crashing the app on launch.
    return {};
  }
}

function write(v: Vault): void {
  writeFileSync(paths.secrets, safeStorage.encryptString(JSON.stringify(v)), { mode: 0o600 });
}

export function getApiKey(): string | undefined {
  return process.env.ANTHROPIC_API_KEY ?? read().anthropicApiKey;
}

export function setApiKey(key: string): void {
  const trimmed = key.trim();
  if (!trimmed) throw new Error('Empty API key');
  write({ ...read(), anthropicApiKey: trimmed });
}

export function clearApiKey(): void {
  const v = read();
  delete v.anthropicApiKey;
  if (Object.keys(v).length === 0 && existsSync(paths.secrets)) unlinkSync(paths.secrets);
  else write(v);
}

export function isEncryptionAvailable(): boolean {
  return safeStorage.isEncryptionAvailable();
}
