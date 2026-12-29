import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { JobPassPorts } from './contract.ts';

export interface OnceComment {
  readonly item: number;
  readonly firstLine: string;
  readonly lines: readonly string[];
}

export const sayOnce: (
  ports: Pick<JobPassPorts, 'tracker'>,
  comment: OnceComment,
) => Op<'said' | 'stands', TrackerError> = notImplemented;
