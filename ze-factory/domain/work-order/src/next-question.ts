import { timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { errorText, readOf, valueOp } from '@better-effect/zf-model';
import type { Read } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import type { OrderTuning } from './order-tuning.ts';

export const NEXT_QUESTION_FILE = 'next-question.json';
export const NEXT_QUESTION_WHAT =
  'The newest question number that the tracker holds (`newest`) and the number for your question (`next`, written as Q<next>). When the read failed, both are null and `error` says why.';
const JSON_INDENT = 2;

export interface QuestionCache {
  readonly ttlMs: number;
  readonly now: () => number;
}

interface Entry {
  readonly newest: number;
  readonly at: number;
  issued: number;
}

export function questionCacheOf(
  context: Pick<OrderTuning, 'orderSpeed'> & { readonly now: () => number },
): { readonly questionCache?: QuestionCache } {
  const ttlMs = context.orderSpeed?.nextQuestionCacheMs ?? 0;
  return ttlMs > 0 ? { questionCache: { ttlMs, now: context.now } } : {};
}

interface Held {
  readonly get: (queue: number) => Entry | undefined;
  readonly set: (queue: number, entry: Entry) => void;
}

const HELD_KEY = Symbol.for('@better-effect/zf-work-order/next-question-cache');

function isHeld(value: unknown): value is Held {
  return (
    isRecord(value) && typeof value['get'] === 'function' && typeof value['set'] === 'function'
  );
}

function heldOf(tracker: object): Held | undefined {
  const found: unknown = Reflect.get(tracker, HELD_KEY);
  if (isHeld(found)) return found;
  if (!Object.isExtensible(tracker)) return undefined;
  const rows = new Map<number, Entry>();
  const made: Held = Object.freeze({
    get: (queue: number) => rows.get(queue),
    set: (queue: number, entry: Entry) => {
      rows.set(queue, entry);
    },
  });
  Object.defineProperty(tracker, HELD_KEY, { value: made, enumerable: false, writable: false });
  return made;
}

function entryOf(held: Held, queue: number, cache: QuestionCache): Entry | undefined {
  const entry = held.get(queue);
  return entry !== undefined && cache.now() - entry.at < cache.ttlMs ? entry : undefined;
}

function textOf(body: Readonly<Record<string, unknown>>): string {
  return `${JSON.stringify(body, undefined, JSON_INDENT)}\n`;
}

export function questionWaitOf(context: Pick<OrderTuning, 'orderSpeed'>): {
  readonly questionWaitMs?: number;
} {
  const waitMs = context.orderSpeed?.nextQuestionWaitMs ?? 0;
  return waitMs > 0 ? { questionWaitMs: waitMs } : {};
}

type Newest = Read<number> | { readonly ok: 'late' };

function newestIn(tracker: IssueTrackerPort, queue: number, waitMs: number): Op<Newest> {
  const read = readOf(tracker.newestQuestion(queue));
  return waitMs > 0
    ? timeout(read, waitMs, { orElse: () => valueOp<Newest>({ ok: 'late' }) })
    : read;
}

export function lateText(waitMs: number): string {
  return `the scan of the question comments did not end in ${String(waitMs)} ms and goes on for a later order`;
}

export function nextQuestionText(
  tracker: IssueTrackerPort,
  queue: number,
  cache?: QuestionCache,
  waitMs = 0,
): Op<string> {
  return op('next-question')(async (ctx) => {
    const held = cache !== undefined && cache.ttlMs > 0 ? heldOf(tracker) : undefined;
    const entry =
      held === undefined || cache === undefined ? undefined : entryOf(held, queue, cache);
    if (entry !== undefined) {
      const next = entry.newest + 1 + entry.issued;
      entry.issued += 1;
      return textOf({ newest: entry.newest, next });
    }
    const read = await ctx.use(newestIn(tracker, queue, waitMs));
    if (read.ok === 'late') {
      return textOf({ newest: null, next: null, error: lateText(waitMs) });
    }
    if (!read.ok) return textOf({ newest: null, next: null, error: errorText(read.error) });
    if (held !== undefined && cache !== undefined) {
      held.set(queue, { newest: read.value, at: cache.now(), issued: 1 });
    }
    return textOf({ newest: read.value, next: read.value + 1 });
  });
}
