import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ProcessLayout } from '@better-effect/tools-process-docs';
import type { JobGit } from '@better-effect/zf-job-contract';
import type { GitError } from '@better-effect/zf-model';

export interface ProcessReads {
  readonly git: JobGit;
  readonly mainClone: string;
  readonly layout: ProcessLayout;
  readonly base: string;
  readonly changes: Map<number, ReadonlySet<string>>;
}

export const changedSince: (
  ports: ProcessReads,
  time: number,
) => Op<ReadonlySet<string>, GitError> = () => {
  return notImplemented();
};

export const existingOf: (
  ports: ProcessReads,
  pages: readonly string[],
) => Op<ReadonlySet<string>, GitError> = () => {
  return notImplemented();
};
