import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import type { ResultEffect } from '@better-effect/zf-model/internal/documents.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';

export type ReviewRead =
  | {
      readonly kind: 'read';
      readonly unresolvedThreads: number;
      readonly decision: string;
    }
  | { readonly kind: 'unread'; readonly why: string };

const REQUEST_CHANGES = 'CHANGES_REQUESTED';
const NOT_READ = 'the review state of the PR was not read';
const NO_PULL = 'the item has no pull request';

function readReview(tracker: TrackerPort, pr: number): Op<ReviewRead> {
  return op('effect-review-read')(async (ctx) => {
    const threads = await ctx.use(attempt(tracker.unresolvedThreads(pr)));
    if (threads.kind === 'failed') return { kind: 'unread', why: threads.error.message };
    const decision = await ctx.use(attempt(tracker.reviewDecision(pr)));
    if (decision.kind === 'failed') return { kind: 'unread', why: decision.error.message };
    return { kind: 'read', unresolvedThreads: threads.value, decision: decision.value };
  });
}

export function reviewFor(
  tracker: TrackerPort,
  effect: ResultEffect,
  pull: number | undefined,
): Op<ReviewRead | undefined> {
  return effect.kind === 'queue-pr' && pull !== undefined
    ? readReview(tracker, pull)
    : op('effect-review-skip')(async () => Promise.resolve(undefined));
}

export function reviewProblem(review: ReviewRead | undefined): string | undefined {
  if (review === undefined) return `${NOT_READ}: ${NO_PULL}`;
  if (review.kind === 'unread') return `${NOT_READ}: ${review.why}`;
  if (review.unresolvedThreads > 0) {
    const noun = review.unresolvedThreads === 1 ? 'thread' : 'threads';
    return `the PR has ${String(review.unresolvedThreads)} unresolved review ${noun}`;
  }
  return review.decision === REQUEST_CHANGES
    ? `the review decision of the PR is ${REQUEST_CHANGES}`
    : undefined;
}
