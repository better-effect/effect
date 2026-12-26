import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorText } from '@better-effect/zf-model';
import { readTwice } from './read-twice.ts';
import type { WorkState } from '@better-effect/zf-model';
import { boundHistory, boundThreads } from './input-bounds.ts';
import type { IssueTrackerPort, PullRequestPort } from '@better-effect/zf-ports';

export const THREADS_FILE = 'pr-threads.json';
export const THREADS_WHAT =
  'Every review thread of the PR: node id (`id`), `isResolved`, `path`, the first comment (`first`) and the newest comments (`recent`), each with its author, time (`createdAt`) and body. Long bodies end with a `[cut: ...]` line. `totalCount` is the number of threads. When `truncated` is true, the file was too big and the threads hold less text, but each thread keeps its `id` and `isResolved`. When the read failed, `threads` is null and `error` says why.';
export const HISTORY_FILE = 'body-history.json';
export const HISTORY_WHAT =
  'The saved texts of the body of the issue, oldest first (`edits`): the first entry is the body at creation, each later entry is the full body after one edit. An empty list means the body was never edited. `totalCount` is the number of saved texts at GitHub. When `truncated` is true, the newest edits are in the file and the oldest edits between the first entry and them are missing. When the read failed, `edits` is null and `error` says why.';

const THREAD_STATES: readonly WorkState[] = Object.freeze(['red', 'green', 'code-review', 'merge']);
const HISTORY_STATES: readonly WorkState[] = Object.freeze([
  'plan',
  'plan-review',
  'red-review',
  'code-review',
]);
const JSON_INDENT = 2;

export function wantsThreads(state: WorkState, pull: number | undefined): pull is number {
  return pull !== undefined && THREAD_STATES.includes(state);
}

export function wantsHistory(state: WorkState): boolean {
  return HISTORY_STATES.includes(state);
}

function textOf(body: unknown): string {
  return `${JSON.stringify(body, undefined, JSON_INDENT)}\n`;
}

export function threadsText(tracker: PullRequestPort, pull: number): Op<string> {
  return op('pr-threads')(async (ctx) => {
    const read = await ctx.use(readTwice(tracker.reviewThreads(pull)));
    return textOf(
      read.ok
        ? { pull, ...boundThreads(read.value), error: null }
        : { pull, threads: null, error: errorText(read.error) },
    );
  });
}

export function historyText(tracker: IssueTrackerPort, issue: number): Op<string> {
  return op('body-history')(async (ctx) => {
    const read = await ctx.use(readTwice(tracker.bodyHistory(issue)));
    return textOf(
      read.ok
        ? { issue, ...boundHistory(read.value.totalCount, read.value.edits), error: null }
        : { issue, edits: null, error: errorText(read.error) },
    );
  });
}
