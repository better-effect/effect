import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { Hit } from './hits.ts';

export const CAUSE_NOT_READ = 'not read: the trace note on the wip branch cannot be read';
export const NEWER_NOT_READ = 'of an older run, a newer cause was not read: ';

export const withCauses: (
  ports: Pick<JobPassPorts, 'git'>,
  hits: readonly Hit[],
) => Op<readonly Hit[]> = () => notImplemented();
