import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts, JobPass } from '@better-effect/zf-job-contract';
import type { Board } from './close-events.ts';
export const closeParents: (
  ports: JobPassPorts,
  pass: JobPass,
  board: Board,
) => Op<readonly string[]> = notImplemented;
