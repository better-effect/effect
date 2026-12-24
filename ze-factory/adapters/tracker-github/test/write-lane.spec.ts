import { describe, expect, it } from '@rstest/core';
import { fakeClock, run } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import { timeout } from '@better-effect/core';
import { HOLD_BASE_MS, HOLD_MAX_MS, HOUR_MS, writeLane } from '../src/write-lane.ts';
import type { WriteLane } from '../src/write-lane.ts';

const LONG = 2 * HOUR_MS;

interface Entry {
  readonly name: string;
  readonly at: number;
}

interface Bench {
  readonly clock: FakeClock;
  readonly entries: Entry[];
  readonly enter: (name: string, call?: EnterCall) => Promise<string>;
}

interface EnterCall {
  readonly creates?: boolean;
  readonly maxWaitMs?: number;
}

function benchOf(lane: WriteLane): Bench {
  const clock = fakeClock();
  const entries: Entry[] = [];
  const enter = async (name: string, call: EnterCall = {}): Promise<string> => {
    const { creates = false, maxWaitMs = LONG } = call;
    const got = await run(lane.enter({ creates, maxWaitMs }), {}, { clock });
    if (got.kind !== 'ok') return got.kind;
    if (got.value.kind === 'refused') return `refused:${String(got.value.waitMs)}`;
    entries.push({ name, at: clock.now() });
    return 'go';
  };
  return { clock, entries, enter };
}

describe('write lane: unit tests generated from this BDD description: Given one lane for all writes to the tracker, When many writes ask to go at once, Then they go in their order with the gap between them, creates also stay below the budget of the rolling hour while other writes pass, a hold stops every write for the named time or for a time that doubles, a write that would wait longer than it may is refused with its wait, and an aborted write leaves the queue', () => {
  it('[WLN-01] three writes that ask at once go in their order with the gap between them (valid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 1000, createsPerHour: 0 }));
    const all = Promise.all([
      bench.enter('a'),
      bench.enter('b', { creates: true }),
      bench.enter('c'),
    ]);
    await bench.clock.advance(0);
    await bench.clock.advance(5000);
    expect(await all).toStrictEqual(['go', 'go', 'go']);
    expect(bench.entries.map((each) => each.at)).toStrictEqual([0, 1000, 2000]);
    expect(
      bench.entries.filter((each) => each.name !== 'b').map((each) => each.name),
    ).toStrictEqual(['a', 'c']);
  });

  it('[WLN-02] a create over the budget of the hour waits until the oldest create is an hour old, and other writes pass (valid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 0, createsPerHour: 2 }));
    await bench.enter('one', { creates: true });
    await bench.clock.advance(60_000);
    await bench.enter('two', { creates: true });
    const third = bench.enter('three', { creates: true });
    const fourth = bench.enter('four', { creates: true });
    expect(await bench.enter('edit')).toBe('go');
    await bench.clock.advance(HOUR_MS);
    expect(await Promise.all([third, fourth])).toStrictEqual(['go', 'go']);
    expect(bench.entries).toStrictEqual([
      { name: 'one', at: 0 },
      { name: 'two', at: 60_000 },
      { name: 'edit', at: 60_000 },
      { name: 'three', at: HOUR_MS },
      { name: 'four', at: HOUR_MS + 60_000 },
    ]);
  });

  it('[WLN-03] a gap of 0 and a budget of 0 turn the pacing off (valid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 0, createsPerHour: 0 }));
    for (let each = 0; each < 50; each += 1) {
      expect(await bench.enter(String(each), { creates: true, maxWaitMs: 0 })).toBe('go');
    }
  });

  it('[WLN-04] a write that would wait longer than it may is refused at once with its wait and takes no place (invalid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 1000, createsPerHour: 0 }));
    await bench.enter('a');
    expect(await bench.enter('b', { maxWaitMs: 999 })).toBe('refused:1000');
    const next = bench.enter('c', { maxWaitMs: 1000 });
    await bench.clock.advance(1000);
    expect(await next).toBe('go');
  });

  it('[WLN-05] a hold with a named time stops waiting and new writes until then, and a shorter hold does not cut it (exceptional)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 0 });
    const bench = benchOf(lane);
    await bench.enter('a');
    const waiting = bench.enter('b');
    expect(lane.hold(0, 120_000)).toBe(120_000);
    expect(lane.hold(0, 5000)).toBe(120_000);
    await bench.clock.advance(119_999);
    expect(bench.entries).toHaveLength(1);
    await bench.clock.advance(1);
    expect(await waiting).toBe('go');
    expect(bench.entries.at(-1)).toStrictEqual({ name: 'b', at: 120_000 });
  });

  it('[WLN-06] holds with no named time double up to the longest hold, two failures of one hold count once, and a write that passed starts again at the base (exceptional)', () => {
    const lane = writeLane({ gapMs: 0, createsPerHour: 0 });
    let now = 0;
    const waits: number[] = [];
    for (let each = 0; each < 6; each += 1) {
      const wait = lane.hold(now, undefined);
      expect(lane.hold(now, undefined)).toBe(wait);
      waits.push(wait);
      now += wait;
    }
    expect(waits).toStrictEqual([
      HOLD_BASE_MS,
      2 * HOLD_BASE_MS,
      4 * HOLD_BASE_MS,
      8 * HOLD_BASE_MS,
      HOLD_MAX_MS,
      HOLD_MAX_MS,
    ]);
    lane.passed();
    expect(lane.hold(now, undefined)).toBe(HOLD_BASE_MS);
  });

  it('[WLN-07] a write that is aborted while it waits leaves the queue, so the next one takes its place (exceptional)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 0 });
    const bench = benchOf(lane);
    await bench.enter('a');
    const cut = run(
      timeout(lane.enter({ creates: false, maxWaitMs: LONG }), 500),
      {},
      { clock: bench.clock },
    );
    await bench.clock.advance(0);
    await bench.clock.advance(500);
    expect((await cut).kind).toBe('failure');
    const next = bench.enter('c');
    await bench.clock.advance(500);
    expect(await next).toBe('go');
    expect(bench.entries.at(-1)).toStrictEqual({ name: 'c', at: 1000 });
  });
});
