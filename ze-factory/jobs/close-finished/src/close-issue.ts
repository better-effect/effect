import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { TrackerComment, TrackerError } from '@better-effect/zf-model';
import type { Hold } from './person-text.ts';

export interface CloseInput {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly word: 'Happened' | 'Verified' | 'Not needed';
  readonly said: string;
  readonly lines: readonly string[];
  readonly reason: 'completed' | 'not planned';
  readonly verdict?: Pick<TrackerComment, 'url' | 'createdAt'>;
}

export type CloseEnd = 'closed' | 'changed' | 'reopened' | 'claimed' | Hold;

export const closeWithEvidence: (
  ports: Pick<JobPassPorts, 'tracker' | 'clock'>,
  input: CloseInput,
) => Op<CloseEnd, TrackerError> = () => {
  return notImplemented();
};
