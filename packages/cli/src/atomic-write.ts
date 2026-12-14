import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from './ports.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export const ATOMIC_TEMP_SUFFIX = '.be-tmp-';

export function incompleteFileError(
  path: string,
  cause: unknown,
  removal: unknown,
): AggregateError {
  return new AggregateError(
    [cause, removal],
    `${errorMessage(cause)}; the incomplete file ${path} could not be removed: ${errorMessage(removal)}; delete it by hand`,
  );
}

export const writeAtomic: (ports: Ports, path: string, content: string) => Op<void> =
  notImplemented;
