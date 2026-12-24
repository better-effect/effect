import { notImplemented } from '@better-effect/kernel';
import type { RepositoryIndex } from './repository.ts';

export interface Reader {
  readonly path: string;
  readonly reason: string;
}

export const findReaders: (
  changed: readonly string[],
  index: RepositoryIndex,
) => readonly Reader[] = notImplemented;

export const renderReport: (
  changed: readonly string[],
  missing: readonly Reader[],
  guide: string,
) => readonly string[] = notImplemented;
