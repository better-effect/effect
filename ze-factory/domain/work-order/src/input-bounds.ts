import type { BodyEdit, ReviewThread } from '@better-effect/zf-model';

export const INPUT_FILE_LIMIT = 200_000;
const FIRST_CUT = 2000;
const RECENT_CUT = 1000;
const SHORT_CUT = 300;
const JSON_INDENT = 2;

export interface ThreadView {
  readonly id: string;
  readonly isResolved: boolean;
  readonly path?: string;
  readonly first?: ReviewThread['first'];
  readonly recent?: ReviewThread['recent'];
}

export interface BoundedThreads {
  readonly totalCount: number;
  readonly truncated: boolean;
  readonly threads: readonly ThreadView[];
}

export interface BoundedHistory {
  readonly totalCount: number;
  readonly truncated: boolean;
  readonly edits: readonly BodyEdit[];
}

export function sizeOf(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value, undefined, JSON_INDENT)).length;
}

export function cutText(text: string, max: number): string {
  return text.length <= max
    ? text
    : `${text.slice(0, max)}\n[cut: ${String(text.length - max)} more characters]`;
}

function cutThread(thread: ReviewThread): ThreadView {
  return {
    ...thread,
    first: { ...thread.first, body: cutText(thread.first.body, FIRST_CUT) },
    recent: thread.recent.map((comment) => ({
      ...comment,
      body: cutText(comment.body, RECENT_CUT),
    })),
  };
}

function bare(thread: ReviewThread): ThreadView {
  return { id: thread.id, isResolved: thread.isResolved, path: thread.path };
}

function shortFirst(thread: ReviewThread): ThreadView {
  return {
    ...bare(thread),
    first: { ...thread.first, body: cutText(thread.first.body, SHORT_CUT) },
  };
}

function idOnly(thread: ReviewThread): ThreadView {
  return { id: thread.id, isResolved: thread.isResolved };
}

function reduced(threads: readonly ReviewThread[]): readonly (readonly ThreadView[])[] {
  return [
    threads.map((thread) => (thread.isResolved ? bare(thread) : cutThread(thread))),
    threads.map(shortFirst),
  ];
}

export function boundThreads(threads: readonly ReviewThread[]): BoundedThreads {
  const totalCount = threads.length;
  const whole = threads.map(cutThread);
  const tiers = [whole, ...reduced(threads)];
  const at = tiers.findIndex((tier) => sizeOf({ totalCount, threads: tier }) <= INPUT_FILE_LIMIT);
  const last = threads.map(idOnly);
  return {
    totalCount,
    truncated: at !== 0,
    threads: at < 0 ? last : (tiers[at] ?? last),
  };
}

function nestedCost(item: unknown): number {
  return sizeOf({ edits: [item] }) - sizeOf({ edits: [] }) + 1;
}

function keepNewest(edits: readonly BodyEdit[], room: number): readonly BodyEdit[] {
  const kept: BodyEdit[] = [];
  let used = 0;
  for (const edit of edits.toReversed()) {
    const size = nestedCost(edit);
    if (used + size > room) break;
    kept.unshift(edit);
    used += size;
  }
  return kept;
}

export function boundHistory(totalCount: number, edits: readonly BodyEdit[]): BoundedHistory {
  const [created, ...later] = edits;
  if (created === undefined) return { totalCount, truncated: totalCount > 0, edits: [] };
  const first = { ...created, text: cutText(created.text, INPUT_FILE_LIMIT / 2) };
  const room =
    INPUT_FILE_LIMIT - sizeOf({ totalCount, truncated: true, edits: [] }) - nestedCost(first);
  const kept = keepNewest(later, room);
  const all = [first, ...kept];
  return {
    totalCount,
    truncated: all.length < totalCount || first.text !== created.text,
    edits: all,
  };
}
