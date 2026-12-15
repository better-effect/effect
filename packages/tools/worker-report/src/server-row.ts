import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export const workerServerRow: (
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  now: number,
) => Op<string | undefined> = notImplemented;
