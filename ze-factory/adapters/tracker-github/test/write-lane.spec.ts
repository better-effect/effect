import { describe, expect, it } from '@rstest/core';
import { fakeClock, run } from '@better-effect/kernel';
import type { Clock, FakeClock } from '@better-effect/kernel';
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
  readonly turns: Map<string, () => void>;
  readonly enter: (name: string, call?: EnterCall) => Promise<string>;
}

interface EnterCall {
  readonly creates?: boolean;
  readonly maxWaitMs?: number;
  readonly createsAfter?: number;
  readonly stopAt?: number;
}

function benchOf(lane: WriteLane): Bench {
  const clock = fakeClock();
  const entries: Entry[] = [];
  const turns: Bench['turns'] = new Map();
  const enter = async (name: string, call: EnterCall = {}): Promise<string> => {
    const { creates = false, maxWaitMs = LONG, createsAfter = 0, stopAt = Infinity } = call;
    const stops = (now: number): string | undefined => (now >= stopAt ? 'paused' : undefined);
    const got = await run(lane.enter({ creates, maxWaitMs, createsAfter, stops }), {}, { clock });
    if (got.kind !== 'ok') return got.kind;
    if (got.value.kind === 'refused') return `refused:${String(got.value.waitMs)}`;
    if (got.value.kind === 'stopped') return `stopped:${got.value.by}`;
    turns.set(name, got.value.notSent);
    entries.push({ name, at: clock.now() });
    return 'go';
  };
  return { clock, entries, turns, enter };
}

describe('write lane: unit tests generated from this BDD description: Given one lane for all writes to the tracker, When many writes ask to go at once, Then they go in their order with the gap between them, also when a hold ends and a new write comes before the earlier ones wake, creates also stay below the budget of the rolling hour while other writes pass, a hold stops every write for the named time or for a time that doubles, a write that would wait longer than it may is refused with its wait, an aborted write leaves the queue, a write that the gate stops or that was never sent uses no place of the hour, and a step whose sequence ends with a create waits for that place', () => {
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
    expect(bench.entries).toStrictEqual([
      { name: 'a', at: 0 },
      { name: 'b', at: 1000 },
      { name: 'c', at: 2000 },
    ]);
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

  it('[WLN-06] holds with no named time double up to the longest hold, two failures of one hold count once, a write that passed starts again at the base, and a write that was still on its way when the hold began does not (exceptional)', () => {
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
    lane.passed(now - 1);
    expect(lane.hold(now, undefined)).toBe(HOLD_MAX_MS);
    now += HOLD_MAX_MS;
    lane.passed(now);
    expect(lane.hold(now, undefined)).toBe(HOLD_BASE_MS);
  });

  it('[WLN-07] a write that is aborted while it waits leaves the queue, so the next one takes its place (exceptional)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 0 });
    const bench = benchOf(lane);
    await bench.enter('a');
    const cut = run(
      timeout(lane.enter({ creates: false, maxWaitMs: LONG, stops: () => undefined }), 500),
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

  it('[WLN-08] a write that the gate stops, at the door or after its wait, and a write that was not sent take no create of the hour (invalid)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 1 });
    const bench = benchOf(lane);
    expect(await bench.enter('a', { creates: true, stopAt: 0 })).toBe('stopped:paused');
    await bench.enter('edit');
    const late = bench.enter('b', { creates: true, stopAt: 1000 });
    await bench.clock.advance(1000);
    expect(await late).toBe('stopped:paused');
    expect(await bench.enter('c', { creates: true, maxWaitMs: 0 })).toBe('go');
    bench.turns.get('c')?.();
    await bench.clock.advance(1000);
    expect(await bench.enter('d', { creates: true, maxWaitMs: 0 })).toBe('go');
    await bench.clock.advance(1000);
    expect(await bench.enter('e', { creates: true, maxWaitMs: 0 })).toContain('refused');
  });

  it('[WLN-09] a step with a create after it waits for that place and takes none itself, and a budget below its need lets it go when the hour is empty (valid, invalid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 0, createsPerHour: 1 }));
    expect(await bench.enter('first', { creates: true, createsAfter: 1 })).toBe('go');
    expect(await bench.enter('step', { createsAfter: 1, maxWaitMs: 1000 })).toBe(
      `refused:${String(HOUR_MS)}`,
    );
    await bench.clock.advance(HOUR_MS);
    expect(await bench.enter('step', { createsAfter: 1, maxWaitMs: 0 })).toBe('go');
    expect(await bench.enter('last', { creates: true, maxWaitMs: 0 })).toBe('go');
  });

  it('[WLN-10] the report has the waits, the longest wait, the refusals and the creates of the hour, and the next report starts at 0 (valid)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 5 });
    const bench = benchOf(lane);
    const all = Promise.all([
      bench.enter('a', { creates: true }),
      bench.enter('b'),
      bench.enter('c'),
      bench.enter('d', { maxWaitMs: 10 }),
    ]);
    await bench.clock.advance(0);
    await bench.clock.advance(2000);
    await all;
    const report = { writes: 3, waited: 2, waitedMs: 3000, longestMs: 2000, refused: 1 };
    expect(lane.report(2000)).toStrictEqual({ ...report, createsInHour: 1 });
    expect(lane.report(HOUR_MS)).toStrictEqual({
      writes: 0,
      waited: 0,
      waitedMs: 0,
      longestMs: 0,
      refused: 0,
      createsInHour: 0,
    });
  });

  it('[WLN-11] when a hold ends, a new write does not pass the earlier ones that still sleep, with a gap and with none (exceptional)', async () => {
    for (const [gapMs, last] of [
      [1000, 122_000],
      [0, 120_002],
    ] as const) {
      const lane = writeLane({ gapMs, createsPerHour: 0 });
      const bench = benchOf(lane);
      lane.hold(0, 120_000);
      const early = Promise.all([bench.enter('a'), bench.enter('b')]);
      const ended: Clock = { ...bench.clock, now: () => 120_000 };
      const call = { creates: false, maxWaitMs: 0, stops: () => undefined };
      const late = await run(lane.enter(call), {}, { clock: ended });
      expect(late).toMatchObject({
        kind: 'ok',
        value: { kind: 'refused', waitMs: last - 120_000 },
      });
      const third = bench.enter('c');
      await bench.clock.advance(0);
      await bench.clock.advance(130_000);
      expect(await early).toStrictEqual(['go', 'go']);
      expect(await third).toBe('go');
      expect(bench.entries.map((entry) => entry.name)).toStrictEqual(['a', 'b', 'c']);
    }
  });

  it('[WLN-12] an edit passes a step that needs two places while only one is free, and the step still waits (valid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 0, createsPerHour: 2 }));
    await bench.enter('one', { creates: true });
    const step = bench.enter('step', { creates: true, createsAfter: 1 });
    expect(await bench.enter('edit', { maxWaitMs: 0 })).toBe('go');
    await bench.clock.advance(HOUR_MS);
    expect(await step).toBe('go');
    expect(bench.entries.map((entry) => entry.name)).toStrictEqual(['one', 'edit', 'step']);
  });

  it('[WLN-13] a write does not count what the earlier ones may create later: a comment behind a step waits for its turn only, and goes when the step or an earlier create gives up (valid, exceptional)', async () => {
    for (const creates of [false, true]) {
      const lane = writeLane({ gapMs: 1000, createsPerHour: 1 });
      const bench = benchOf(lane);
      await bench.enter('edit');
      const cut = run(
        timeout(
          lane.enter({ creates, createsAfter: 1, maxWaitMs: LONG, stops: () => undefined }),
          500,
        ),
        {},
        { clock: bench.clock },
      );
      const comment = bench.enter('comment', { creates: true, maxWaitMs: 2000 });
      await bench.clock.advance(0);
      await bench.clock.advance(500);
      expect((await cut).kind).toBe('failure');
      await bench.clock.advance(1500);
      expect(await comment).toBe('go');
      expect(await bench.enter('next', { creates: true, maxWaitMs: 2000 })).toContain('refused');
    }
  });
});
