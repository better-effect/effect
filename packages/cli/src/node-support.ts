import type { ExecFileException } from 'node:child_process';
import type { Stats } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { errorCode } from '@better-effect/kernel/guards';
import type { EntryKind } from './dist-scan.ts';
import type { ExecResult } from './ports.ts';

const MISSING_PATH_CODES: readonly string[] = Object.freeze(['ENOENT', 'ENOTDIR']);

export function isMissingPath(thrown: unknown): boolean {
  const code = errorCode(thrown);
  return code !== undefined && MISSING_PATH_CODES.includes(code);
}

export function isNotDirectory(thrown: unknown): boolean {
  return errorCode(thrown) === 'ENOTDIR';
}

export async function makeParent(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
}

export function kindOf(stats: Stats): EntryKind {
  if (stats.isFile()) return 'file';
  return stats.isDirectory() ? 'directory' : 'other';
}

export function permissionsOf(stats: Stats): number {
  return stats.mode & 0o777;
}

export function stoppedBy(error: ExecFileException | null): Pick<ExecResult, 'stopped'> {
  return error?.killed === true ? { stopped: 'timeout' } : {};
}
