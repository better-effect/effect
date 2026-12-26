import { describe, expect, it } from '@rstest/core';
import { fakeClock, run } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import { timeout } from '@better-effect/core';
import {
  HOLD_BASE_MS,
  HOLD_MAX_MS,
  HOUR_MS,
  QUEUE_WAIT_MAX_MS,
  writeLane,
} from '../src/write-lane.ts';
import type { WriteLane } from '../src/write-lane.ts';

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
  readonly createsAfter?: number;
  readonly stopAt?: number;
}

function benchOf(lane: WriteLane): Bench {
  const clock = fakeClock();
  const entries: Entry[] = [];
  const turns: Bench['turns'] = new Map();
  const enter = async (name: string, call: EnterCall = {}): Promise<string> => {
    const { creates = false, createsAfter = 0, stopAt = Infinity } = call;
    const stops = (now: number): string | undefined => (now >= stopAt ? 'paused' : undefined);
    const got = await run(lane.enter({ creates, createsAfter, stops }), {}, { clock });
    if (got.kind !== 'ok') return got.kind;
    if (got.value.kind === 'refused') return `refused:${String(got.value.waitMs)}`;
    if (got.value.kind === 'stopped') return `stopped:${got.value.by}`;
    turns.set(name, got.value.notSent);
    entries.push({ name, at: clock.now() });
    return 'go';
  };
  return { clock, entries, turns, enter };
}

describe('write lane: unit tests generated from this BDD description: Given one lane for all writes to the tracker, When many writes ask to go at once, Then they go in their order with the gap between them, creates also stay below the budget of the rolling hour while other writes pass, a hold stops every write for the named time or for a time that doubles, a write never sleeps on a hold or on a full hour but is refused at once with its wait, the queue for the gap is at most a short time long, an aborted write leaves the queue, a write that the gate stops or that was never sent uses no place of the hour, and a step whose sequence ends with a create is refused while that create has no place, and a write that was never sent also gives back its place in the gap and its count (WLN-14, WLN-15), and the lane tells how long it stays shut with no refusal in its count (WLN-16)', () => {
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

  it('[WLN-02] a create over the budget of the hour is refused at once with the time until the oldest create is an hour old, and other writes pass (valid, invalid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 0, createsPerHour: 2 }));
    await bench.enter('one', { creates: true });
    await bench.clock.advance(60_000);
    await bench.enter('two', { creates: true });
    expect(await bench.enter('three', { creates: true })).toBe(
      `refused:${String(HOUR_MS - 60_000)}`,
    );
    expect(await bench.enter('edit')).toBe('go');
    await bench.clock.advance(HOUR_MS - 60_000);
    expect(await bench.enter('four', { creates: true })).toBe('go');
    expect(await bench.enter('five', { creates: true })).toBe('refused:60000');
  });

  it('[WLN-03] a gap of 0 and a budget of 0 turn the pacing off (valid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 0, createsPerHour: 0 }));
    for (let each = 0; each < 50; each += 1) {
      expect(await bench.enter(String(each), { creates: true })).toBe('go');
    }
  });

  it('[WLN-04] a write whose turn is further away than the longest queue is refused at once with its wait and takes no place, and one gap that is longer than that still lets one write wait (invalid, valid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 1000, createsPerHour: 0 }));
    const places = QUEUE_WAIT_MAX_MS / 1000 + 1;
    const all = Array.from({ length: places }, async (_each, at) => bench.enter(String(at)));
    expect(await bench.enter('late')).toBe(`refused:${String(QUEUE_WAIT_MAX_MS + 1000)}`);
    await bench.clock.advance(QUEUE_WAIT_MAX_MS);
    expect(new Set(await Promise.all(all))).toStrictEqual(new Set(['go']));
    const slow = benchOf(writeLane({ gapMs: 60_000, createsPerHour: 0 }));
    await slow.enter('a');
    const next = slow.enter('b');
    expect(await slow.enter('c')).toBe('refused:120000');
    await slow.clock.advance(60_000);
    expect(await next).toBe('go');
  });

  it('[WLN-05] a hold with a named time refuses new writes at once and a waiting write at its turn, and a shorter hold does not cut it (exceptional)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 0 });
    const bench = benchOf(lane);
    await bench.enter('a');
    const waiting = bench.enter('b');
    expect(lane.hold(0, 120_000)).toBe(120_000);
    expect(lane.hold(0, 5000)).toBe(120_000);
    expect(await bench.enter('c')).toBe('refused:120000');
    await bench.clock.advance(1000);
    expect(await waiting).toBe('refused:119000');
    await bench.clock.advance(118_999);
    expect(await bench.enter('d')).toBe('refused:1');
    await bench.clock.advance(1);
    expect(await bench.enter('e')).toBe('go');
    expect(bench.entries.map((entry) => entry.name)).toStrictEqual(['a', 'e']);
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
      timeout(lane.enter({ creates: false, stops: () => undefined }), 500),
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
    expect(await bench.enter('c', { creates: true })).toBe('go');
    bench.turns.get('c')?.();
    await bench.clock.advance(1000);
    expect(await bench.enter('d', { creates: true })).toBe('go');
    await bench.clock.advance(1000);
    expect(await bench.enter('e', { creates: true })).toContain('refused');
  });

  it('[WLN-09] a step with a create after it needs that place too and takes none itself, and a sequence that needs more than the whole hour never starts (valid, invalid)', async () => {
    const bench = benchOf(writeLane({ gapMs: 0, createsPerHour: 2 }));
    await bench.enter('one', { creates: true });
    expect(await bench.enter('issue', { creates: true, createsAfter: 1 })).toContain('refused');
    expect(await bench.enter('step', { createsAfter: 1 })).toBe('go');
    expect(await bench.enter('two', { creates: true })).toBe('go');
    expect(await bench.enter('late', { createsAfter: 1 })).toBe(`refused:${String(HOUR_MS)}`);
    await bench.clock.advance(HOUR_MS);
    expect(await bench.enter('issue', { creates: true, createsAfter: 1 })).toBe('go');
    const small = benchOf(writeLane({ gapMs: 0, createsPerHour: 1 }));
    expect(await small.enter('issue', { creates: true, createsAfter: 1 })).toContain('refused');
    expect(await small.enter('comment', { creates: true })).toBe('go');
  });

  it('[WLN-10] the report has the waits, the longest wait, the refusals and the creates of the hour, and the next report starts at 0 (valid)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 5 });
    const bench = benchOf(lane);
    const all = Promise.all([
      bench.enter('a', { creates: true }),
      bench.enter('b'),
      bench.enter('c'),
      bench.enter('d', { createsAfter: 6 }),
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

  it('[WLN-13] a write does not count what the earlier ones may create later: two comments wait for their turn with one place left, the first one goes and the second one is refused at its turn (valid, exceptional)', async () => {
    const bench = benchOf(writeLane({ gapMs: 1000, createsPerHour: 1 }));
    await bench.enter('edit');
    const first = bench.enter('first', { creates: true });
    const second = bench.enter('second', { creates: true });
    await bench.clock.advance(1000);
    expect(await first).toBe('go');
    await bench.clock.advance(1000);
    expect(await second).toBe(`refused:${String(HOUR_MS - 1000)}`);
  });

  it('[WLN-14] a write that was never sent gives back its gap and its count (exceptional)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 0 });
    const bench = benchOf(lane);
    await bench.enter('a');
    bench.turns.get('a')?.();
    const next = bench.enter('b');
    await bench.clock.advance(0);
    expect(bench.entries.at(-1)).toStrictEqual({ name: 'b', at: 0 });
    expect(await next).toBe('go');
    expect(lane.report(0)).toMatchObject({ writes: 1, waited: 0 });
  });

  it('[WLN-15] a late give-back leaves the gap of a later write and the next report alone (invalid)', async () => {
    const lane = writeLane({ gapMs: 1000, createsPerHour: 5 });
    const bench = benchOf(lane);
    await bench.enter('a', { creates: true });
    await bench.clock.advance(1000);
    await bench.enter('b');
    expect(lane.report(1000)).toMatchObject({ writes: 2 });
    bench.turns.get('a')?.();
    const next = bench.enter('c');
    await bench.clock.advance(1000);
    expect(await next).toBe('go');
    expect(bench.entries.at(-1)).toStrictEqual({ name: 'c', at: 2000 });
    expect(lane.report(2000)).toMatchObject({ writes: 1, createsInHour: 0 });
  });

  it('[WLN-16] the lane tells how long it stays shut for a number of creates and counts no refusal for the question (valid, invalid, exceptional)', async () => {
    const lane = writeLane({ gapMs: 0, createsPerHour: 3 });
    const bench = benchOf(lane);
    expect(lane.shut(3, 0)).toBe(0);
    await bench.enter('one', { creates: true });
    expect(lane.shut(2, 1000)).toBe(0);
    expect(lane.shut(3, 1000)).toBe(HOUR_MS - 1000);
    expect(lane.hold(1000, 5000)).toBe(5000);
    expect(lane.shut(0, 2000)).toBe(4000);
    expect(lane.shut(0, 6000)).toBe(0);
    expect(lane.report(6000)).toMatchObject({ writes: 1, refused: 0 });
  });
});
