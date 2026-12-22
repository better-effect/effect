import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type {
  BodyEdit,
  IssueSnapshot,
  PullSnapshot,
  ReviewThread,
  TrackerError,
} from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import type { Bench } from './fake-bench.ts';
import { fault } from './fake-tracker-parts.ts';

export interface ReviewSeed {
  readonly login: string;
  readonly reviewThreads?: Readonly<Record<number, readonly ReviewThread[]>> | undefined;
  readonly bodyEdits?: Readonly<Record<number, readonly BodyEdit[]>> | undefined;
}

export type ReviewMethods = Pick<
  TrackerPort,
  | 'reviewThreads'
  | 'replyThread'
  | 'resolveThread'
  | 'unresolveThread'
  | 'convertToDraft'
  | 'bodyHistory'
>;

function missing(what: string, write: boolean): TrackerError {
  return fault(`${what} not found`, 'unrecognized', 404, write);
}

export function fakeReviewMethods(
  seed: ReviewSeed,
  b: Bench<keyof TrackerPort, TrackerError>,
  issues: ReadonlyMap<number, IssueSnapshot>,
  pulls: Map<number, PullSnapshot>,
): ReviewMethods {
  const threads = new Map<number, ReviewThread[]>();
  for (const [pr, list] of Object.entries(seed.reviewThreads ?? {})) {
    threads.set(Number(pr), [...list]);
  }
  const change = (
    id: string,
    patch: (thread: ReviewThread) => ReviewThread,
  ): OpResult<void, TrackerError> => {
    for (const [pr, list] of threads) {
      if (list.some((thread) => thread.id === id)) {
        threads.set(
          pr,
          list.map((thread) => (thread.id === id ? patch(thread) : thread)),
        );
        return ok(undefined);
      }
    }
    return err(missing(`thread ${id}`, true));
  };
  return {
    reviewThreads: (pr) =>
      b.invoke('reviewThreads', [pr], () =>
        pulls.has(pr) ? ok(threads.get(pr) ?? []) : err(missing(`pull ${String(pr)}`, false)),
      ),
    replyThread: (thread, body) =>
      b.invoke('replyThread', [thread, body], () =>
        change(thread, (found) => ({
          ...found,
          recent: [...found.recent, { author: seed.login, body }],
        })),
      ),
    resolveThread: (thread) =>
      b.invoke('resolveThread', [thread], () =>
        change(thread, (found) => ({ ...found, isResolved: true })),
      ),
    unresolveThread: (thread) =>
      b.invoke('unresolveThread', [thread], () =>
        change(thread, (found) => ({ ...found, isResolved: false })),
      ),
    convertToDraft: (pr) =>
      b.invoke('convertToDraft', [pr], () => {
        const found = pulls.get(pr);
        if (found === undefined) return err(missing(`pull ${String(pr)}`, true));
        pulls.set(pr, { ...found, draft: true });
        return ok(undefined);
      }),
    bodyHistory: (n) =>
      b.invoke('bodyHistory', [n], () =>
        issues.has(n) ? ok(seed.bodyEdits?.[n] ?? []) : err(missing(`issue ${String(n)}`, false)),
      ),
  };
}
