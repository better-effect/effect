import { describe, expect, it } from '@rstest/core';
import { DEFAULT_SIGNAL, err, ok, run } from '@better-effect/kernel';
import type { Clock, RunContext } from '@better-effect/kernel';
import { linkAbort } from '@better-effect/kernel/internal';
import { TrackerError } from '@better-effect/zf-model';
import type { ItemChange, ItemEvents } from '@better-effect/zf-ports';
import { FEED_NOTE_EVERY_MS, FEED_REST_MS, changeFeed, sinceOf } from '../src/change-feed.ts';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const EVERY_MS = 15_000;
const DOWN = new TrackerError({ message: 'down', class: 'outage', status: 502, write: false });

function stampOf(at: number): string {
  return new Date(at).toISOString().replace(/\.\d+Z$/u, 'Z');
}

async function untilAborted(signal: AbortSignal | null | undefined): Promise<never> {
  const { promise, reject } = Promise.withResolvers<never>();
  const child = {
    signal: signal ?? DEFAULT_SIGNAL,
    abort: () => {
      reject(new Error('aborted'));
    },
  };
  const unlink = linkAbort(signal ?? undefined, child);
  try {
    return await promise;
  } finally {
    unlink();
  }
}

interface World {
  now: number;
  readonly rows: Map<number, string>;
  events: ItemEvents;
  whole: boolean;
  down: boolean;
  eventsDown: boolean;
  hang: boolean;
  readonly asked: (string | undefined)[];
  eventReads: number;
}

function rigOf() {
  const world: World = {
    now: START,
    rows: new Map([[1, stampOf(START - 5000)]]),
    events: { ids: [1], edges: [] },
    whole: true,
    down: false,
    eventsDown: false,
    hang: false,
    asked: [],
    eventReads: 0,
  };
  const clock: Clock = {
    now: () => world.now,
    sleep: async (ms, options) => {
      if (world.hang) world.now += ms;
      else await untilAborted(options?.signal);
    },
  };
  const feed = changeFeed({
    config: { enabled: true, everySeconds: 15, maxAgeSeconds: 600 },
    now: () => world.now,
    port: {
      itemsSince:
        (since) =>
        async (...args) => {
          const ctx: RunContext | undefined = args.at(-1);
          world.asked.push(since);
          if (world.hang) await untilAborted(ctx?.signal);
          if (world.down) return err(DOWN);
          const rows: ItemChange[] = [...world.rows].map(([number, updatedAt]) => ({
            number,
            updatedAt,
          }));
          return ok({ rows, whole: world.whole });
        },
      newestEvents: () => async () => {
        world.eventReads += 1;
        return Promise.resolve(world.eventsDown ? err(DOWN) : ok(world.events));
      },
    },
  });
  const tick = async (ms = EVERY_MS): Promise<void> => {
    world.now += ms;
    await run(feed.poll(), {}, { clock });
  };
  const ticks = async (count: number): Promise<void> => {
    for (let at = 0; at < count; at += 1) await tick();
  };
  const read = (item: number, on?: readonly number[]) => ({
    item,
    at: world.now,
    ...(on === undefined ? {} : { on }),
  });
  return { world, feed, tick, ticks, read };
}

describe('the change feed: unit tests generated from this BDD description: Given one poll that names the items updated on the tracker, When a reader asks if an item changed since it was read, Then an item with no news is unchanged (CFD-01), a change of any machine makes it changed for two polls (CFD-02), nothing is trusted before the first poll, after failed polls or after the age limit (CFD-03, CFD-04), a gap makes every earlier read old (CFD-05), a row that comes late or out of order counts as news (CFD-06), an edge that moves no update time comes from the events (CFD-07, CFD-08), a poll that hangs ends and rests (CFD-09), a clock that jumps back polls at once (CFD-10), and the report counts the work of a minute (CFD-11)', () => {
  it('[CFD-01] an item with no news since its read is unchanged, and the cursor asks one minute back (valid)', async () => {
    const { world, feed, tick, ticks, read } = rigOf();
    await tick(0);
    world.now += 1;
    const entry = read(7);
    await ticks(3);
    expect(feed.unchanged(entry, 'item')).toBe(true);
    expect(world.asked.slice(0, 2)).toStrictEqual([undefined, stampOf(START - 65_000)]);
    expect(sinceOf('2026-12-18T10:00:30Z')).toBe('2026-12-18T09:59:30Z');
  });

  it('[CFD-02] a change of another machine between two polls makes the read old, and a read is trusted again after the second poll (valid)', async () => {
    const { world, feed, tick, read } = rigOf();
    await tick(0);
    world.now += 1;
    const before = read(7);
    world.rows.set(7, stampOf(world.now));
    expect(feed.unchanged(before, 'item')).toBe(true);
    await tick();
    expect(feed.unchanged(before, 'item')).toBe(false);
    world.now += 1;
    const between = read(7);
    expect(feed.unchanged(between, 'item')).toBe(true);
    await tick();
    expect(feed.unchanged(between, 'item')).toBe(false);
    world.now += 1;
    const after = read(7);
    await tick();
    expect(feed.unchanged(after, 'item')).toBe(true);
  });

  it('[CFD-03] nothing is trusted before the first poll, and a read from before it is never trusted (invalid)', async () => {
    const { feed, tick, read } = rigOf();
    const early = read(7);
    expect(feed.unchanged(early, 'item')).toBe(false);
    expect(feed.provenAt()).toBeUndefined();
    await tick();
    expect(feed.unchanged(early, 'item')).toBe(false);
  });

  it('[CFD-04] failed polls end the trust after three intervals, the first good poll gives it back with no change lost, and an old read is never trusted (invalid, exceptional)', async () => {
    const { world, feed, tick, ticks, read } = rigOf();
    await tick(0);
    world.now += 1;
    const same = read(7);
    const other = read(8);
    world.down = true;
    await ticks(2);
    expect(feed.unchanged(same, 'item')).toBe(true);
    await tick(EVERY_MS + 1);
    expect(feed.unchanged(same, 'item')).toBe(false);
    world.rows.set(8, stampOf(world.now));
    world.down = false;
    await tick(FEED_REST_MS);
    expect(feed.unchanged(same, 'item')).toBe(true);
    expect(feed.unchanged(other, 'item')).toBe(false);
    await ticks(40);
    expect(feed.unchanged(same, 'item')).toBe(false);
  });

  it('[CFD-05] an answer that does not reach back to the last one makes every earlier read old (exceptional)', async () => {
    const { world, feed, tick, read } = rigOf();
    await tick(0);
    world.now += 1;
    const before = read(7);
    world.whole = false;
    await tick();
    expect(feed.unchanged(before, 'item')).toBe(false);
    expect(feed.provenAt()).toBeUndefined();
    world.whole = true;
    world.now += 1;
    const after = read(7);
    await tick();
    expect(feed.unchanged(after, 'item')).toBe(true);
    expect(feed.unchanged(before, 'item')).toBe(false);
  });

  it('[CFD-06] a row that shows up late with an older time than the cursor is news (exceptional)', async () => {
    const { world, feed, tick, read } = rigOf();
    world.rows.set(9, stampOf(START));
    await tick(0);
    world.now += 1;
    const entry = read(7);
    world.rows.set(7, stampOf(START - 3000));
    await tick();
    expect(feed.unchanged(entry, 'item')).toBe(false);
    expect(feed.unchanged({ ...entry, item: 9 }, 'item')).toBe(false);
  });

  it('[CFD-07] a new blocker moves no update time and still makes the blockers old, while the item stays unchanged (exceptional)', async () => {
    const { world, feed, tick, ticks, read } = rigOf();
    await tick(0);
    world.now += 1;
    const entry = read(7, [3]);
    await ticks(1);
    expect(feed.unchanged(entry, 'edges')).toBe(true);
    world.events = { ids: [2, 1], edges: [{ id: 2, number: 7 }] };
    await ticks(3);
    expect(feed.unchanged(entry, 'edges')).toBe(false);
    expect(feed.unchanged(entry, 'item')).toBe(true);
    expect(world.eventReads).toBe(2);
  });

  it('[CFD-08] the blockers are old when a blocker changed, when the blockers are not known, and when the events left a gap or fail (invalid, exceptional)', async () => {
    const { world, feed, tick, ticks, read } = rigOf();
    await tick(0);
    world.now += 1;
    const entry = read(7, [3]);
    expect(feed.unchanged(read(7), 'edges')).toBe(false);
    world.rows.set(3, stampOf(world.now));
    await tick();
    expect(feed.unchanged(entry, 'edges')).toBe(false);
    world.now += 1;
    const free = read(7, []);
    world.events = { ids: [90, 91], edges: [] };
    await ticks(3);
    expect(feed.unchanged(free, 'edges')).toBe(false);
    world.now += 1;
    const last = read(7, []);
    world.eventsDown = true;
    await ticks(9);
    expect(feed.unchanged(last, 'edges')).toBe(false);
    expect(feed.unchanged(last, 'item')).toBe(true);
  });

  it('[CFD-09] a poll that hangs ends at its limit, and two failures in a row rest one minute (exceptional)', async () => {
    const { world, feed, tick } = rigOf();
    world.hang = true;
    await tick(0);
    await tick();
    expect(world.asked).toHaveLength(2);
    await tick();
    expect(world.asked).toHaveLength(2);
    world.hang = false;
    await tick(FEED_REST_MS);
    expect(world.asked).toHaveLength(3);
    expect(feed.unchanged({ item: 7, at: world.now }, 'item')).toBe(true);
  });

  it('[CFD-10] a poll waits for its interval, and a clock that jumped back polls at once and trusts no read from later (exceptional)', async () => {
    const { world, feed, tick, read } = rigOf();
    await tick(0);
    await tick(5000);
    expect(world.asked).toHaveLength(1);
    const later = read(7);
    await tick(-3_600_000);
    expect(world.asked).toHaveLength(2);
    expect(feed.unchanged(later, 'item')).toBe(false);
    expect(feed.young(later)).toBe(false);
  });

  it('[CFD-11] the report counts the polls, the news and the served reads of a minute, and starts again (valid)', async () => {
    const { world, feed, tick, ticks } = rigOf();
    expect(feed.report()).toBeUndefined();
    await tick(0);
    world.rows.set(7, stampOf(START));
    await ticks(3);
    feed.noteServed();
    expect(feed.report()).toBeUndefined();
    world.now = START + FEED_NOTE_EVERY_MS;
    expect(feed.report()).toStrictEqual({ polls: 4, failed: 0, gaps: 0, changed: 2, served: 1 });
    world.now += FEED_NOTE_EVERY_MS;
    expect(feed.report()).toBeUndefined();
    expect(feed.provenAt()).toBe(START + 2 * EVERY_MS);
  });
});
