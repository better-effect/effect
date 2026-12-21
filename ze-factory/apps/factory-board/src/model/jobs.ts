import { notImplemented } from '@better-effect/kernel';
import type { BoardComment, JobRow } from './types.ts';

export const jobRows: (sweepComments: readonly BoardComment[], now: number) => readonly JobRow[] =
  notImplemented;
