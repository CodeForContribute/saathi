/**
 * THE ISOLATION BOUNDARY.
 *
 * Private-mode conversations must never reach a cloud prompt. That is enforced
 * structurally rather than by a filter: cloud and private memory live in two
 * separate SQLite files, and a cloud-mode store is handed only the cloud handle.
 * A cloud session cannot read private rows because it holds no connection
 * through which to read them.
 *
 * The asymmetry is deliberate and one-directional:
 *   cloud session  -> {cloud}            (private is unreachable)
 *   local session  -> {cloud, private}   (nothing leaves the machine anyway)
 *
 * If you are editing this file, the two tests in test/isolation.test.ts exist to
 * stop you breaking that. Do not delete them.
 */
import { DatabaseSync } from 'node:sqlite';
import { paths } from '../config/paths.ts';
import { SCHEMA } from './schema.ts';
import type { Mode } from '../../shared/types.ts';

export interface MemoryHandles {
  cloud: DatabaseSync;
  /** Absent in cloud mode. Its absence *is* the privacy guarantee. */
  private?: DatabaseSync;
}

function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

let cloudHandle: DatabaseSync | undefined;
let privateHandle: DatabaseSync | undefined;

/** Opened once per process and reused; SQLite handles are cheap to share. */
export function openHandles(mode: Mode): MemoryHandles {
  cloudHandle ??= openDb(paths.memoryDb);
  if (mode === 'cloud') return { cloud: cloudHandle };
  privateHandle ??= openDb(paths.privateDb);
  return { cloud: cloudHandle, private: privateHandle };
}

export function closeHandles(): void {
  cloudHandle?.close();
  privateHandle?.close();
  cloudHandle = undefined;
  privateHandle = undefined;
}
