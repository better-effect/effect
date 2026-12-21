import { notImplemented } from '@better-effect/kernel';
import type { BoardComment, MarkedComment } from './types.ts';

export const markedComments: (comments: readonly BoardComment[]) => readonly MarkedComment[] =
  notImplemented;

export const skippedComments: (comments: readonly BoardComment[]) => readonly BoardComment[] =
  notImplemented;

export const heldIssues: (comments: readonly BoardComment[], now: number) => readonly number[] =
  notImplemented;
