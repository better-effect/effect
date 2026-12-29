import { notImplemented } from '@better-effect/kernel';
import type { PullCheck } from '@better-effect/zf-model';
import type { FailedKey } from './failed-run.ts';

export interface PullFacts {
  readonly files: readonly string[] | undefined;
  readonly checks: readonly Pick<PullCheck, 'status'>[];
}

export const isOutsidePull: (
  keys: readonly Pick<FailedKey, 'paths'>[],
  facts: PullFacts,
) => boolean = () => notImplemented();
