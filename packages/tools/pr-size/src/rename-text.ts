import { notImplemented } from '@better-effect/kernel';

export const RENAME_TRAILER_KEY = 'Rename-only';
export const LINE_ADDED = 'line added';
export const LINE_REMOVED = 'line removed';
export const FINAL_NEWLINE = 'final newline';

export interface Rename {
  readonly oldName: string;
  readonly newName: string;
}

export interface Unexplained {
  readonly line: number;
  readonly token: string;
}

export const renameOf: (text: string) => Rename | undefined = notImplemented;

export const applyRenames: (text: string, renames: readonly Rename[]) => string = notImplemented;

export const firstUnexplained: (expected: string, actual: string) => Unexplained | undefined =
  notImplemented;

export const explainChange: (
  before: string,
  after: string,
  renames: readonly Rename[],
) => Unexplained | undefined = notImplemented;
