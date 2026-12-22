import type { FailureClass } from '@better-effect/zf-model';
import { TrackerError } from '@better-effect/zf-model';
import type { LabelChange, TrackerPort } from '@better-effect/zf-ports';

export const READS: ReadonlySet<keyof TrackerPort> = Object.freeze(
  new Set<keyof TrackerPort>([
    'login',
    'canWrite',
    'issue',
    'comments',
    'pull',
    'pullComments',
    'pullLabels',
    'openPullOf',
    'queueState',
    'unresolvedThreads',
    'reviewThreads',
    'bodyHistory',
    'reviewDecision',
    'newestQuestion',
    'dependencies',
    'claimRefs',
    'sweepLog',
    'search',
    'failedLog',
  ]),
);

export function fault(
  message: string,
  failureClass: FailureClass,
  status: number | undefined,
  write: boolean,
): TrackerError {
  return new TrackerError({ message, class: failureClass, status, write });
}

export function notFound(what: string, write: boolean): TrackerError {
  return fault(`${what} not found`, 'unrecognized', 404, write);
}

export interface PullLabelBook {
  readonly of: (pr: number) => readonly string[];
  readonly change: (pr: number, change: LabelChange) => void;
}

export function pullLabelBook(
  seed: Readonly<Record<number, readonly string[]>> | undefined,
): PullLabelBook {
  const held = new Map<number, readonly string[]>();
  for (const [pr, labels] of Object.entries(seed ?? {})) held.set(Number(pr), [...labels]);
  const of = (pr: number): readonly string[] => held.get(pr) ?? [];
  return {
    of,
    change: (pr, change) => {
      const kept = of(pr).filter((label) => !change.remove.includes(label));
      held.set(pr, [...kept, ...change.add.filter((label) => !kept.includes(label))]);
    },
  };
}
