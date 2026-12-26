import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { IssueSnapshot, TrackerComment, TrackerError } from '@better-effect/zf-model';
import type { HeldItem } from './held-items.ts';
import type { IssueTrackerPort } from './issue-tracker-port.ts';
import type { TrackerPacing } from './tracker.ts';

export interface FreshItem {
  readonly issue: IssueSnapshot;
  readonly comments: readonly TrackerComment[];
}

type ItemsRead = NonNullable<TrackerPacing['heldItems']>;
type Prefetch = NonNullable<TrackerPacing['prefetch']>;
type Flush = NonNullable<TrackerPacing['flush']>;

function isItemsRead(value: unknown): value is ItemsRead {
  return typeof value === 'function';
}

function isPrefetch(value: unknown): value is Prefetch {
  return typeof value === 'function';
}

function isFlush(value: unknown): value is Flush {
  return typeof value === 'function';
}

function graphItem(port: object, n: number): Op<HeldItem | undefined> {
  return op('fresh-graph-item')(async (ctx) => {
    const read: unknown = Reflect.get(port, 'heldItems');
    if (!isItemsRead(read)) return undefined;
    const got = await ctx.use(settle(read([n], { blockers: [n] })));
    return got.kind === 'ok' ? got.value.get(n) : undefined;
  });
}

export function freshItem(
  port: Pick<IssueTrackerPort, 'issue' | 'comments'>,
  n: number,
): Op<FreshItem, TrackerError> {
  return op<{ errors: TrackerError }>('fresh-item')(async (ctx) => {
    const item = await ctx.use(graphItem(port, n));
    if (item?.comments !== undefined) return { issue: item.issue, comments: item.comments };
    if (item !== undefined) return { issue: item.issue, comments: await ctx.use(port.comments(n)) };
    const [issue, comments] = await ctx.use(all([port.issue(n), port.comments(n)]));
    return { issue, comments };
  });
}

export function freshComments(
  port: Pick<IssueTrackerPort, 'comments'>,
  n: number,
): Op<readonly TrackerComment[], TrackerError> {
  return op<{ errors: TrackerError }>('fresh-comments')(async (ctx) => {
    const item = await ctx.use(graphItem(port, n));
    return item?.comments ?? ctx.use(port.comments(n));
  });
}

export function prefetchItems(
  port: object,
  numbers: readonly number[],
  blockers: readonly number[] = [],
  watched = false,
): Op<void> {
  return op('prefetch-items')(async (ctx) => {
    const fetch: unknown = Reflect.get(port, 'prefetch');
    if (!isPrefetch(fetch) || numbers.length === 0) return;
    await ctx.use(settle(fetch(numbers, watched ? { blockers, watched } : { blockers })));
  });
}

export function flushTracker(port: object): void {
  const flush: unknown = Reflect.get(port, 'flush');
  if (isFlush(flush)) flush();
}
