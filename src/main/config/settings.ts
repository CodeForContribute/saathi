import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { paths } from './paths.ts';
import { DEFAULT_SETTINGS, type Settings } from '../../shared/types.ts';

let cache: Settings | undefined;

export function getSettings(): Settings {
  if (cache) return cache;
  if (!existsSync(paths.settings)) return (cache = { ...DEFAULT_SETTINGS });
  try {
    const parsed = JSON.parse(readFileSync(paths.settings, 'utf8')) as Partial<Settings>;
    // Merge over defaults so a settings file written by an older build still loads.
    return (cache = { ...DEFAULT_SETTINGS, ...parsed });
  } catch {
    return (cache = { ...DEFAULT_SETTINGS });
  }
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch };
  writeFileSync(paths.settings, JSON.stringify(next, null, 2), { mode: 0o600 });
  return (cache = next);
}
