import path from 'node:path';
import type { Ran } from '@better-effect/zf-ports';
import { LOCKFILE } from './lockfile-repair.ts';

export const SYNC_ARGS: readonly string[] = Object.freeze(['nx', 'sync']);
export const SYNC_STEP_MS = 5 * 60_000;
export const SYNC_MISMATCH = 'The workspace is out of sync';
const TSCONFIG_PREFIX = 'tsconfig';
const JSON_SUFFIX = '.json';
const UNTRACKED_MARK = '??';
const STATUS_PATH_AT = 3;

export function syncMismatch(ran: Ran): boolean {
  if (ran.kind !== 'ran' || ran.output.code === 0) return false;
  return `${ran.output.stdout}${ran.output.stderr}`.includes(SYNC_MISMATCH);
}

export function tsconfigPath(file: string): boolean {
  const name = path.posix.basename(file);
  return name.startsWith(TSCONFIG_PREFIX) && name.endsWith(JSON_SUFFIX);
}

function repairedPath(file: string): boolean {
  return file === LOCKFILE || tsconfigPath(file);
}

export function repairedPaths(status: readonly string[]): readonly string[] {
  return status
    .filter((line) => !line.startsWith(UNTRACKED_MARK))
    .map((line) => line.slice(STATUS_PATH_AT))
    .filter(repairedPath);
}

export function repairedOnly(status: readonly string[]): boolean {
  return status.length > 0 && repairedPaths(status).length === status.length;
}
