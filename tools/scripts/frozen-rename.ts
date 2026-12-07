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
  throw notImplemented(text);
}

export function applyRenames(text: string, renames: readonly Rename[]): string {
  throw notImplemented(text, renames);
}

export function firstUnexplained(expected: string, actual: string): Unexplained | undefined {
  throw notImplemented(expected, actual);
}

export function explainChange(
  before: string,
  after: string,
  renames: readonly Rename[],
): Unexplained | undefined {
  throw notImplemented(before, after, renames);
}

export async function renameRepair(
  cwd: string,
  from: string,
): Promise<Result<RenameVerdict | undefined, RenameFailure>> {
  throw notImplemented(cwd, from);
}
