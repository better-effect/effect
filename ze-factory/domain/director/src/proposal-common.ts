import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { STOP_CAUSE, attempt } from '@better-effect/zf-model';
import type { ResultFile, StateError } from '@better-effect/zf-model';
import { GO } from './finish-stage.ts';
import type { ActInput } from './finish-stage.ts';
import { endingOf, patchRun, roundOrFail } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';

export type Change = NonNullable<ResultFile['change']>;

const UNSAFE_SEGMENT: Readonly<RegExp> = Object.freeze(
  /^(?:\.git.*|\.husky|node_modules|\.env.*)$/iu,
);

export function unsafeSegment(segment: string): boolean {
  return (
    segment.length === 0 || segment === '.' || segment === '..' || UNSAFE_SEGMENT.test(segment)
  );
}

export function unsafePath(file: string): boolean {
  return /\p{Cc}/u.test(file) || file.split('/').some(unsafeSegment);
}

export function retry(a: ActInput, held: Held, why: string): Op<Step, StateError> {
  return roundOrFail(a.d, held.slot.slot, held.run, {
    cause: 'result-invalid',
    lines: [why],
    files: [],
    effectsDone: held.run.effectsDone,
  });
}

export function stop(cause: string): Step {
  return {
    kind: 'ending',
    ending: endingOf({ outcome: 'failed', releaseReason: 'stopped', cause, keepWorktree: true }),
  };
}

export function stoppedByPerson(): Step {
  return {
    kind: 'ending',
    ending: endingOf({
      outcome: 'stopped',
      releaseReason: 'stopped',
      cause: STOP_CAUSE,
      keepWorktree: true,
    }),
  };
}

export function headProblem(change: Change): string | undefined {
  const { message, base } = change;
  const invalid =
    !/^[a-f0-9]{40}$/u.test(base) ||
    message.trim().length === 0 ||
    message.length > 200 ||
    /[\r\n\0]/u.test(message);
  return invalid ? 'Invalid base or commit subject.' : undefined;
}

export interface CommitInput {
  readonly path: string;
  readonly head: string;
  readonly change: Change;
  readonly digestOf: (after: string) => string;
}

function commitMessage(change: Change): string {
  const { message, trailers = [] } = change;
  return trailers.length === 0 ? message : [message, '', ...trailers].join('\n');
}

export function commitRecorded(a: ActInput, held: Held, input: CommitInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('commit-recorded')(async (inner) => {
    const { d } = a;
    const { path, head, change } = input;
    const commit = await inner.use(attempt(d.git.commitStaged(path, commitMessage(change))));
    if (commit.kind !== 'ok') return stop('director-commit-failed');
    const after = await inner.use(attempt(d.git.head(path)));
    if (after.kind !== 'ok' || after.value === head) return stop('director-commit-unconfirmed');
    await inner.use(
      patchRun(d, held.slot.slot, (r) => ({
        ...r,
        proposal: {
          base: change.base,
          head: after.value,
          digest: input.digestOf(after.value),
          verified: false,
          commits: (r.proposal?.commits ?? 0) + 1,
        },
      })),
    );
    return GO;
  });
}
