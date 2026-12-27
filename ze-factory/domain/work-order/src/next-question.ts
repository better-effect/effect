import { timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, propertyOf } from '@better-effect/kernel/guards';
import { errorText, readOf, valueOp } from '@better-effect/zf-model';
import type { Read } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import type { OrderTuning } from './order-tuning.ts';

export const NEXT_QUESTION_FILE = 'next-question.json';
export const NEXT_QUESTION_WHAT =
  'The newest question number that the tracker holds (`newest`) and the number for your question (`next`, written as Q<next>). When `next` is `Q<n>`, write `Q<n>` as it stands: the agent-director puts in the number. When the read failed, both are null and `error` says why.';
export const QUESTION_ID_PLACE = 'Q<n>';
const BY_RUNNER = Object.freeze({
  newest: null,
  next: QUESTION_ID_PLACE,
  how: 'Write `Q<n>` as it stands in the title and in the reply line. The agent-director puts in the number when it takes your result. Do not ask for this file again.',
});
const JSON_INDENT = 2;

export interface QuestionCache {
  readonly ttlMs: number;
  readonly now: () => number;
  readonly byRunner?: boolean;
}

interface Entry {
  readonly newest: number;
  readonly at: number;
  issued: number;
}

export function questionCacheOf(
  context: Pick<OrderTuning, 'orderSpeed' | 'numberQuestions'> & { readonly now: () => number },
): { readonly questionCache?: QuestionCache } {
  const ttlMs = context.orderSpeed?.nextQuestionCacheMs ?? 0;
  if (context.numberQuestions === true) {
    return { questionCache: { ttlMs, now: context.now, byRunner: true } };
  }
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
  const found = propertyOf(tracker, HELD_KEY, isHeld);
  if (found !== undefined) return found;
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

export function newestIn(tracker: IssueTrackerPort, queue: number, waitMs: number): Op<Newest> {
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
  if (cache?.byRunner !== true) return readQuestionText(tracker, queue, cache, waitMs);
  return op('next-question-place')(async () => Promise.resolve(textOf(BY_RUNNER)));
}

function readQuestionText(
  tracker: IssueTrackerPort,
  queue: number,
  cache: QuestionCache | undefined,
  waitMs: number,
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

export interface QuestionNumbers {
  readonly take: () => Op<number | undefined>;
}

const TITLE_ID: Readonly<RegExp> = Object.freeze(/^##[ \t]+(Q[^\s:]+):/mu);
const BARE_WORD: Readonly<RegExp> = Object.freeze(/^QUESTION(?=\r?$|[ \t:])/mu);
const PLAIN_ID: Readonly<RegExp> = Object.freeze(/^Q\d+$/u);
const FALLBACK_ID: Readonly<RegExp> = Object.freeze(/^Q#\d+(?:-\d+)?$/u);
const CARRIED_ID: Readonly<RegExp> = Object.freeze(/^[ \t:]+(Q(?:\d+|#\d+(?:-\d+)?))(?![\w-])/u);

function renamed(text: string, written: string, id: string): string {
  if (FALLBACK_ID.test(written)) {
    return text.replaceAll(new RegExp(`\\b${written}(?!\\w|-\\d)`, 'gu'), id);
  }
  return PLAIN_ID.test(written)
    ? text.replaceAll(new RegExp(`\\b${written}\\b`, 'gu'), id)
    : text.replaceAll(`${written}:`, `${id}:`);
}

function bareMarked(body: string, id: string): string {
  const word = BARE_WORD.exec(body);
  if (word === null) return body;
  const end = word.index + word[0].length;
  const carried = CARRIED_ID.exec(body.slice(end))?.[1];
  return carried === undefined
    ? `${body.slice(0, end)} ${id}${body.slice(end)}`
    : renamed(body, carried, id);
}

export function withQuestionId(body: string, id: string): string {
  const written = TITLE_ID.exec(body)?.[1];
  const placed = body.replaceAll(QUESTION_ID_PLACE, id);
  if (written === undefined) return bareMarked(placed, id);
  if (written === QUESTION_ID_PLACE || written === id) return placed;
  return renamed(placed, written, id);
}
