import { all, timeout } from '@better-effect/core';
import type { TimeoutLimitError } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { ChangeFeedConfig, TrackerError } from '@better-effect/zf-model';
import type { ChangeFeedPort, ItemChanges, ItemEvents } from '@better-effect/zf-ports';

export const FEED_NOTE_EVERY_MS = 60_000;
export const FEED_OVERLAP_MS = 60_000;
export const FEED_LIMIT_MS = 10_000;
export const FEED_REST_MS = 60_000;
const FAILS_BEFORE_REST = 2;
const EVENT_EVERY = 4;
const EVENT_TRUST = 2;
const TRUST_POLLS = 3;
const SECOND_MS = 1000;
const EARLY_MS = 1000;
const MILLIS: Readonly<RegExp> = Object.freeze(/\.\d+Z$/u);

export type FeedCover = 'item' | 'edges';

export interface Watched {
  readonly item: number;
  readonly at: number;
  readonly on?: readonly number[];
}

export interface FeedReport {
  readonly polls: number;
  readonly failed: number;
  readonly gaps: number;
  readonly changed: number;
  readonly served: number;
}

export interface ChangeFeed {
  readonly poll: () => Op<void>;
  readonly unchanged: (entry: Watched, cover: FeedCover) => boolean;
  readonly young: (entry: Watched) => boolean;
  readonly provenAt: () => number | undefined;
  readonly noteServed: () => void;
  readonly report: () => FeedReport | undefined;
}

interface Track {
  readonly trustMs: number;
  from: number;
  okAt: number;
  before: number | undefined;
  again: readonly number[];
  readonly changed: Map<number, number>;
}

interface Memory {
  readonly items: Track;
  readonly edges: Track;
  cursor: string | undefined;
  versions: ReadonlyMap<number, string>;
  seen: ReadonlySet<number>;
  nextAt: number;
  eventsAt: number;
  failsInRow: number;
  count: { polls: number; failed: number; gaps: number; changed: number; served: number };
  notedAt: number | undefined;
}

export interface FeedInput {
  readonly port: ChangeFeedPort;
  readonly config: ChangeFeedConfig;
  readonly now: () => number;
}

function newTrack(trustMs: number): Track {
  return {
    trustMs,
    from: Infinity,
    okAt: -Infinity,
    before: undefined,
    again: [],
    changed: new Map(),
  };
}

function noCount(): Memory['count'] {
  return { polls: 0, failed: 0, gaps: 0, changed: 0, served: 0 };
}

export function sinceOf(cursor: string): string {
  return new Date(Date.parse(cursor) - FEED_OVERLAP_MS).toISOString().replace(MILLIS, 'Z');
}

interface Span {
  readonly start: number;
  readonly end: number;
}

function marked(track: Track, span: Span, fresh: readonly number[], oldest: number): void {
  for (const [item, at] of track.changed) {
    if (at < oldest) track.changed.delete(item);
  }
  for (const item of [...track.again, ...fresh]) track.changed.set(item, span.end);
  track.again = fresh;
  track.before = track.from === Infinity ? undefined : track.okAt;
  track.okAt = span.start;
  if (track.from === Infinity) track.from = span.start;
}

function broken(track: Track, span: Span): void {
  track.from = span.end;
  track.before = undefined;
}

function takeItems(memory: Memory, found: ItemChanges, span: Span, oldest: number): void {
  const { items, versions, cursor } = memory;
  const fresh = found.rows.filter((row) => versions.get(row.number) !== row.updatedAt);
  marked(
    items,
    span,
    fresh.map((row) => row.number),
    oldest,
  );
  memory.count.changed += fresh.length;
  if (cursor !== undefined && !found.whole) {
    broken(items, span);
    memory.count.gaps += 1;
  }
  memory.versions = new Map(found.rows.map((row) => [row.number, row.updatedAt]));
  let newest = cursor;
  for (const { updatedAt } of found.rows) {
    if (newest === undefined || updatedAt > newest) newest = updatedAt;
  }
  memory.cursor = newest;
}

function takeEvents(memory: Memory, found: ItemEvents, span: Span, oldest: number): void {
  const { edges, seen } = memory;
  const first = edges.from === Infinity;
  const fresh = found.edges.filter((edge) => !seen.has(edge.id)).map((edge) => edge.number);
  marked(edges, span, fresh, oldest);
  if (!first && !found.ids.some((id) => seen.has(id)) && found.ids.length > 0) {
    broken(edges, span);
    memory.count.gaps += 1;
  }
  memory.seen = new Set(found.ids);
}

type Asked<A> = Op<Result<A, TrackerError | TimeoutLimitError>>;

function bounded<A>(made: Op<A, TrackerError>): Asked<A> {
  return settle(timeout(made, FEED_LIMIT_MS));
}

function okOf<A>(got: Result<A, TrackerError | TimeoutLimitError> | undefined, memory: Memory) {
  if (got === undefined) return undefined;
  if (got.kind === 'ok') return got.value;
  memory.count.failed += 1;
  return undefined;
}

const NOT_ASKED = Object.freeze(
  op('change-feed-not-asked')(async () => Promise.resolve(undefined)),
);

function isDue(at: number, dueAt: number, everyMs: number): boolean {
  return at >= dueAt - EARLY_MS || at < dueAt - everyMs;
}

export function changeFeed(input: FeedInput): ChangeFeed {
  const { port, config, now } = input;
  const everyMs = config.everySeconds * SECOND_MS;
  const maxAgeMs = config.maxAgeSeconds * SECOND_MS;
  const memory: Memory = {
    items: newTrack(everyMs * TRUST_POLLS),
    edges: newTrack(everyMs * EVENT_EVERY * EVENT_TRUST),
    cursor: undefined,
    versions: new Map(),
    seen: new Set(),
    nextAt: -Infinity,
    eventsAt: -Infinity,
    failsInRow: 0,
    count: noCount(),
    notedAt: undefined,
  };
  const quiet = (track: Track, item: number, at: number): boolean => {
    const age = now() - track.okAt;
    const live = age >= 0 && age <= track.trustMs;
    return live && at >= track.from && at > (track.changed.get(item) ?? -Infinity);
  };
  const young = (entry: Watched): boolean => {
    const age = now() - entry.at;
    return age >= 0 && age < maxAgeMs;
  };
  return {
    poll: () =>
      op('change-feed-poll')(async (ctx) => {
        const start = now();
        const waitMs = memory.failsInRow >= FAILS_BEFORE_REST ? FEED_REST_MS : everyMs;
        if (!isDue(start, memory.nextAt, waitMs)) return;
        const eventsDue = isDue(start, memory.eventsAt, everyMs * EVENT_EVERY);
        memory.count.polls += 1;
        const since = memory.cursor === undefined ? undefined : sinceOf(memory.cursor);
        const [changes, events] = await ctx.use(
          all([
            bounded(port.itemsSince(since)),
            eventsDue ? bounded(port.newestEvents()) : NOT_ASKED,
          ]),
        );
        const span = { start, end: now() };
        const oldest = start - maxAgeMs;
        const items = okOf(changes, memory);
        const edges = okOf(events, memory);
        memory.failsInRow = items === undefined ? memory.failsInRow + 1 : 0;
        memory.nextAt = start + (memory.failsInRow >= FAILS_BEFORE_REST ? FEED_REST_MS : everyMs);
        if (eventsDue) memory.eventsAt = start + everyMs * EVENT_EVERY;
        if (items !== undefined) takeItems(memory, items, span, oldest);
        if (edges !== undefined) takeEvents(memory, edges, span, oldest);
      }),
    unchanged: (entry, cover) => {
      if (!young(entry)) return false;
      if (cover === 'item') return quiet(memory.items, entry.item, entry.at);
      return (
        entry.on !== undefined &&
        quiet(memory.edges, entry.item, entry.at) &&
        entry.on.every((item) => quiet(memory.items, item, entry.at))
      );
    },
    young,
    provenAt: () => memory.items.before,
    noteServed: () => {
      memory.count.served += 1;
    },
    report: () => {
      const at = now();
      memory.notedAt ??= at;
      if (at - memory.notedAt < FEED_NOTE_EVERY_MS || memory.count.polls === 0) return undefined;
      const report = memory.count;
      memory.count = noCount();
      memory.notedAt = at;
      return report;
    },
  };
}
