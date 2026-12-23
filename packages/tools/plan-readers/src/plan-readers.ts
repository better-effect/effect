import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { PlanReadersError } from './errors.ts';

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export interface Sources {
  readonly readText: (path: string) => Op<string, PlanReadersError>;
  readonly trackedPaths: (root: string) => Op<readonly string[], PlanReadersError>;
  readonly issueBody: (number: number) => Op<string, PlanReadersError>;
}

export const run: (args: readonly string[], sources: Sources) => Op<Outcome> = notImplemented;
