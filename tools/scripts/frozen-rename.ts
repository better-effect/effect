import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { GateFailure } from './frozen-history.ts';

export const RENAME_TRAILER_KEY = 'Rename-only';
export const LINE_ADDED = 'line added';
export const LINE_REMOVED = 'line removed';

export interface Rename {
  readonly oldName: string;
  readonly newName: string;
}

export type RenameFailure = GateFailure;

export interface Unexplained {
  readonly line: number;
  readonly token: string;
}

export interface RenameVerdict {
  readonly names: number;
  readonly problems: readonly string[];
}

export function parseRenameTrailer(text: string): Result<Rename, RenameFailure> {
  notImplemented(text);
  return ok({ oldName: '', newName: '' });
}

export function applyRenames(text: string, renames: readonly Rename[]): string {
  notImplemented(text, renames);
  return text;
}

export function firstUnexplained(expected: string, actual: string): Unexplained | undefined {
  notImplemented(expected, actual);
  return undefined;
}

export function explainChange(
  before: string,
  after: string,
  renames: readonly Rename[],
): Unexplained | undefined {
  notImplemented(before, after, renames);
  return undefined;
}

export async function renameRepair(
  cwd: string,
  from: string,
): Promise<Result<RenameVerdict | undefined, RenameFailure>> {
  notImplemented(cwd, from);
  return await Promise.resolve(ok(undefined));
}
