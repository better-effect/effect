import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
import type { JobPassPorts } from './contract.ts';

export const traceText: (
  ports: Pick<JobPassPorts, 'git'>,
  note: Pick<TrackerComment, 'body'>,
) => Op<string | undefined> = () => {
  return notImplemented();
};
