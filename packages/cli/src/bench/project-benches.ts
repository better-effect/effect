import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { Series } from './stats.ts';
import type { Worktree } from './types.ts';

export type BenchSide = 'before' | 'after';

export interface BenchTask {
  readonly id: string;
  readonly series: Series;
}

export interface BenchComparison {
  readonly id: string;
  readonly before?: BenchTask;
  readonly after?: BenchTask;
  readonly ratio?: number;
}

export interface BenchFailure {
  readonly path: string;
  readonly side: BenchSide;
  readonly reason: string;
}

export interface ProjectBenches {
  readonly comparisons: readonly BenchComparison[];
  readonly failures: readonly BenchFailure[];
}

export const measureProjectBenches: (
  before: Worktree,
  after: Worktree,
  ports: Ports,
) => Op<ProjectBenches | undefined> = notImplemented;
