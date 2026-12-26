import type { IdSource, Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { BundleSize } from './bundle.ts';
import type { Worktree } from './types.ts';

export type WorkersSizes = Readonly<Record<string, Omit<BundleSize, 'minBrotli'>>>;

export type WorkersBundle =
  | { readonly kind: 'measured'; readonly sizes: WorkersSizes }
  | { readonly kind: 'skipped'; readonly note: string }
  | { readonly kind: 'absent' };

export const measureWorkersBundle: (
  side: Worktree,
  ports: Ports,
  ids?: IdSource,
) => Op<WorkersBundle> = notImplemented;
