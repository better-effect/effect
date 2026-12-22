import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, TrackerError } from '@better-effect/zf-model';
import type { ResultEffect, ReviewThread } from '@better-effect/zf-model';
import type { PullRequestPort } from '@better-effect/zf-ports';
import { isThread } from './effect-kinds.ts';
import type { Back, Out, ThreadEffect } from './effect-kinds.ts';
import type { WriteJob } from './effect-types.ts';

export type ThreadRead =
  | { readonly kind: 'read'; readonly threads: readonly ReviewThread[] }
  | { readonly kind: 'unread'; readonly why: string };

const NO_PULL = 'the item has no pull request';

function failure(message: string): TrackerError {
  return new TrackerError({
    message,
    class: 'invalid-transition',
    status: undefined,
    write: true,
  });
}

function wrongPull(e: ThreadEffect, pull: number): string {
  return `PR #${String(e.pr)} is not the PR of the run (#${String(pull)})`;
}

export function threadsFor(
  tracker: PullRequestPort,
  effect: ResultEffect,
  pull: number | undefined,
): Op<ThreadRead | undefined> {
  return op('effect-threads-read')(async (ctx) => {
    if (pull === undefined || !isThread(effect)) return undefined;
    const read = await ctx.use(attempt(tracker.reviewThreads(pull)));
    return read.kind === 'ok'
      ? { kind: 'read', threads: read.value }
      : { kind: 'unread', why: read.error.message };
  });
}

export function threadProblem(
  e: ThreadEffect,
  pull: number | undefined,
  read: ThreadRead | undefined,
  body: string,
): string | undefined {
  if (pull === undefined) return NO_PULL;
  if (e.pr !== pull) return wrongPull(e, pull);
  if (read === undefined || read.kind === 'unread') {
    return `the review threads of the PR were not read: ${read?.why ?? NO_PULL}`;
  }
  if (!read.threads.some((thread) => thread.id === e.thread)) {
    return `thread ${e.thread} is no review thread of PR #${String(pull)}`;
  }
  return e.kind === 'reply-thread' && body.trim() === '' ? 'the reply is empty' : undefined;
}

function standsAs(job: WriteJob, e: ThreadEffect, thread: ReviewThread): boolean {
  switch (e.kind) {
    case 'reply-thread': {
      const own = thread.recent.findLast((comment) => comment.author === job.d.login);
      return own?.body.trim() === job.body.trim();
    }
    case 'resolve-thread':
      return thread.isResolved;
    case 'reopen-thread':
      return !thread.isResolved;
    default:
      return e satisfies never;
  }
}

function seenThread(job: WriteJob, e: ThreadEffect): Op<ReviewThread, TrackerError> {
  return op<{ errors: TrackerError }>('thread-seen')(async (ctx) => {
    if (job.pull === undefined) return ctx.fail(failure(NO_PULL));
    if (e.pr !== job.pull) return ctx.fail(failure(wrongPull(e, job.pull)));
    const threads = await ctx.use(job.d.tracker.reviewThreads(job.pull));
    const found = threads.find((thread) => thread.id === e.thread);
    return (
      found ??
      ctx.fail(failure(`thread ${e.thread} is no review thread of PR #${String(job.pull)}`))
    );
  });
}

function act(job: WriteJob, e: ThreadEffect): Op<void, TrackerError> {
  const { tracker } = job.d;
  switch (e.kind) {
    case 'reply-thread':
      return tracker.replyThread(e.thread, job.body);
    case 'resolve-thread':
      return tracker.resolveThread(e.thread);
    case 'reopen-thread':
      return tracker.unresolveThread(e.thread);
    default:
      return e satisfies never;
  }
}

export function threadWrite(job: WriteJob, e: ThreadEffect): Out {
  return op<{ errors: TrackerError }>('write-thread')(async (ctx) => {
    const thread = await ctx.use(seenThread(job, e));
    if (!standsAs(job, e, thread)) await ctx.use(act(job, e));
    return {};
  });
}

export function threadBack(job: WriteJob, e: ThreadEffect): Back {
  return op<{ errors: TrackerError }>('back-thread')(async (ctx) => {
    const thread = await ctx.use(seenThread(job, e));
    return standsAs(job, e, thread) ? {} : undefined;
  });
}
