import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { HeavyLanes, LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { followWindow } from '../src/queue-follow.ts';
import { heavyQueue } from '../src/queue.ts';
import type { HeavyRequest } from '../src/queue-state.ts';

const POLL = 500;
const WINDOW = 20_000;
const NEVER = (): boolean => false;

function request(slot: string, follows = false): HeavyRequest {
  return {
    kind: 'gate',
    slot,
    issue: 7,
    label: `${slot}-${follows ? 'rerun' : 'preflight'}`,
    gate: 'preflight',
    ...(follows ? { follows: true } : {}),
  };
}

function fakeLanes(width: number): HeavyLanes & { readonly holders: LaneHolder[] } {
  const held = new Set<number>();
  const holders: LaneHolder[] = [];
  const takeLane = (holder: LaneHolder): LaneTaken | undefined => {
    for (let lane = 0; lane < width; lane += 1) {
      if (!held.has(lane)) {
        held.add(lane);
        holders.push(holder);
        return {
          lane,
          release: () => async () => {
            held.delete(lane);
            return Promise.resolve(ok(undefined));
          },
          refresh: () => async () => Promise.resolve(ok(undefined)),
        };
      }
    }
    return undefined;
  };
  return { holders, take: (holder) => async () => Promise.resolve(ok(takeLane(holder))) };
}

function rigOf(width: number, followWindowMs: number, shortWidth = 1) {
  const clock = fakeClock();
  const log = fakeLog();
  const lanes = fakeLanes(width);
  const queue = heavyQueue(
    { clock, log, lanes, shortLanes: fakeLanes(shortWidth), pid: 10, home: '/h' },
    { width, shortWidth, slowWaitMs: 600_000, pollMs: POLL, beatMs: 1_000_000, followWindowMs },
  );
  const sleeping = (ms: number, value = 'v'): Op<string> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
      return value;
    });
  const started = (slot: string): readonly string[] =>
    log.events
      .filter((event) => event.slot === slot && event.event === 'heavy-started')
      .map((event) => event.event);
  const tick = async (ms: number): Promise<void> => {
    await clock.advance(ms);
  };
  return { clock, queue, lanes, sleeping, started, tick };
}

describe('window for the follow-on runs of a slot in the long group: unit tests generated from this BDD description: Given a heavy queue whose long group keeps a follow window after a job of a slot ended well, When another slot waits for the lane and the first slot queues a follow-on run after some seconds, Then the follow-on run takes the lane before the waiting slot, the waiting slot starts when the window ends with no follow-on run, a window of 0 and a failed job keep the present order, a wider queue reserves one lane for each window, and the lane holder tells that the job follows (HVQ-80 to HVQ-86), and a fresh job of the slot of the window has no right to the reserved lane (HVQ-120), and when fewer lanes stay the windows with no waiting rerun end first (HVQ-129)', () => {
  it('[HVQ-80] with no window another slot takes the freed lane before the follow-on run of the first slot (valid)', async () => {
    const rig = rigOf(1, 0);
    const first = run(rig.queue.run(request('a'), NEVER, rig.sleeping(1000)));
    await rig.tick(0);
    const other = run(rig.queue.run(request('b'), NEVER, rig.sleeping(60_000)));
    await rig.tick(1000);
    await rig.tick(POLL);
    await rig.tick(POLL);
    await first;
    const follow = run(rig.queue.run(request('a', true), NEVER, rig.sleeping(10)));
    await rig.tick(0);
    expect(rig.started('b')).toHaveLength(1);
    expect(rig.started('a')).toHaveLength(1);
    await rig.tick(60_000);
    await rig.tick(POLL);
    await rig.tick(10);
    expect((await other).kind).toBe('ok');
    expect((await follow).kind).toBe('ok');
  });

  it('[HVQ-81] with a window the follow-on run of the first slot takes the lane before the waiting slot, which starts when the follow-on run and its own window ended (valid)', async () => {
    const rig = rigOf(1, WINDOW);
    const first = run(rig.queue.run(request('a'), NEVER, rig.sleeping(1000)));
    await rig.tick(0);
    const other = run(rig.queue.run(request('b'), NEVER, rig.sleeping(5)));
    await rig.tick(1000);
    await rig.tick(POLL);
    await first;
    await rig.tick(5000);
    expect(rig.started('b')).toHaveLength(0);
    const follow = run(rig.queue.run(request('a', true), NEVER, rig.sleeping(100)));
    await rig.tick(0);
    expect(rig.started('a')).toHaveLength(2);
    expect(rig.started('b')).toHaveLength(0);
    await rig.tick(100);
    await follow;
    await rig.tick(WINDOW - POLL);
    expect(rig.started('b')).toHaveLength(0);
    await rig.tick(POLL);
    await rig.tick(POLL);
    await rig.tick(5);
    expect((await other).kind).toBe('ok');
    expect(rig.started('b')).toHaveLength(1);
  });

  it('[HVQ-82] a window that ends with no follow-on run lets the waiting slot start (invalid)', async () => {
    const rig = rigOf(1, WINDOW);
    const first = run(rig.queue.run(request('a'), NEVER, rig.sleeping(1000)));
    await rig.tick(0);
    const other = run(rig.queue.run(request('b'), NEVER, rig.sleeping(5)));
    await rig.tick(1000);
    await first;
    await rig.tick(WINDOW - POLL);
    expect(rig.started('b')).toHaveLength(0);
    await rig.tick(POLL);
    await rig.tick(POLL);
    await rig.tick(5);
    expect((await other).kind).toBe('ok');
    expect(rig.started('b')).toHaveLength(1);
  });

  it('[HVQ-83] a job that failed opens no window, so the waiting slot starts after one poll (invalid)', async () => {
    const rig = rigOf(1, WINDOW);
    const broken = new ExecError({ message: 'broke', command: ['pnpm'], reason: 'failed' });
    const first = run(
      rig.queue.run(request('a'), NEVER, async () =>
        Promise.resolve({ kind: 'failure' as const, error: broken }),
      ),
    );
    await rig.tick(0);
    const other = run(rig.queue.run(request('b'), NEVER, rig.sleeping(5)));
    await rig.tick(0);
    await first;
    await rig.tick(POLL);
    await rig.tick(POLL);
    await rig.tick(5);
    expect((await other).kind).toBe('ok');
    expect(rig.started('b')).toHaveLength(1);
  });

  it('[HVQ-84] a follow-on run of another slot does not use the window of the first slot (exceptional)', async () => {
    const rig = rigOf(1, WINDOW);
    const first = run(rig.queue.run(request('a'), NEVER, rig.sleeping(1000)));
    await rig.tick(0);
    await rig.tick(1000);
    await first;
    const stranger = run(rig.queue.run(request('c', true), NEVER, rig.sleeping(5)));
    await rig.tick(POLL);
    await rig.tick(POLL);
    expect(rig.started('c')).toHaveLength(0);
    await rig.tick(WINDOW);
    await rig.tick(POLL);
    await rig.tick(5);
    expect((await stranger).kind).toBe('ok');
  });

  it('[HVQ-120] a fresh job of the slot of the window waits like the jobs of the other slots, and the older job of another slot starts first when the window ends (invalid)', async () => {
    const rig = rigOf(1, WINDOW);
    const first = run(rig.queue.run(request('a'), NEVER, rig.sleeping(1000)));
    await rig.tick(0);
    const other = run(rig.queue.run(request('b'), NEVER, rig.sleeping(5)));
    await rig.tick(1000);
    await first;
    const fresh = run(rig.queue.run(request('a'), NEVER, rig.sleeping(5)));
    await rig.tick(WINDOW - POLL);
    expect(rig.started('a')).toHaveLength(1);
    expect(rig.started('b')).toHaveLength(0);
    await rig.tick(POLL);
    await rig.tick(POLL);
    expect(rig.started('b')).toHaveLength(1);
    expect(rig.started('a')).toHaveLength(1);
    await rig.tick(5);
    await rig.tick(WINDOW + POLL);
    await rig.tick(POLL);
    await rig.tick(5);
    expect((await other).kind).toBe('ok');
    expect((await fresh).kind).toBe('ok');
    expect(rig.started('a')).toHaveLength(2);
  });

  it('[HVQ-85] a window takes one lane of a wider queue and spare shows it, and it frees the lane when it ends (valid)', async () => {
    const rig = rigOf(2, WINDOW);
    const first = run(rig.queue.run(request('a'), NEVER, rig.sleeping(1000)));
    await rig.tick(0);
    await rig.tick(1000);
    await first;
    expect(rig.queue.spare?.('long')).toBe(true);
    const busy = run(rig.queue.run(request('b'), NEVER, rig.sleeping(WINDOW * 2)));
    await rig.tick(0);
    expect(rig.queue.spare?.('long')).toBe(false);
    const third = run(rig.queue.run(request('c'), NEVER, rig.sleeping(5)));
    await rig.tick(POLL);
    expect(rig.started('c')).toHaveLength(0);
    await rig.tick(WINDOW);
    await rig.tick(POLL);
    await rig.tick(5);
    expect((await third).kind).toBe('ok');
    await rig.tick(WINDOW * 2);
    await busy;
  });

  it('[HVQ-86] the lane holder of a follow-on run says that it follows and the holder of a plain run does not (valid)', async () => {
    const rig = rigOf(1, 0);
    const first = run(rig.queue.run(request('a'), NEVER, rig.sleeping(1)));
    await rig.tick(0);
    await rig.tick(1);
    await first;
    const follow = run(rig.queue.run(request('a', true), NEVER, rig.sleeping(1)));
    await rig.tick(POLL);
    await rig.tick(0);
    await rig.tick(1);
    await follow;
    expect(rig.lanes.holders.map((holder) => holder.follows)).toStrictEqual([undefined, true]);
  });
});

describe('follow window bookkeeping: unit tests generated from this BDD description: Given a follow window of some milliseconds, When slots open, close and read it, Then a window is owned by its slot until it ends, counts as a reservation for the other slots, the oldest windows go first when fewer lanes are left, and a length of 0 never opens (HVQ-87 to HVQ-89)', () => {
  it('[HVQ-87] a window is owned by its slot, reserves a lane for the others, ends on time and can be closed (valid)', () => {
    const windows = followWindow(1000);
    windows.open('long', 'a', 0);
    windows.open('long', 'b', 100);
    expect(windows.owns('long', 'a', 500)).toBe(true);
    expect(windows.owns('short', 'a', 500)).toBe(false);
    expect(windows.slots('long', 500)).toStrictEqual(['a', 'b']);
    expect(windows.count('long', 500)).toBe(2);
    expect(windows.count('long', 1000)).toBe(1);
    expect(windows.slots('long', 1000)).toStrictEqual(['b']);
    windows.close('long', 'b');
    expect(windows.count('long', 1000)).toBe(0);
  });

  it('[HVQ-89] a smaller number of lanes drops the oldest windows, a change of the short group drops no long window, a larger number drops none, and ended windows do not count (valid, invalid, exceptional)', () => {
    const windows = followWindow(1000);
    windows.open('long', 'a', 0);
    windows.open('long', 'b', 100);
    windows.open('long', 'c', 200);
    windows.keep('short', 0, 300);
    windows.keep('long', 5, 300);
    expect(windows.count('long', 300)).toBe(3);
    windows.keep('long', 2, 300);
    expect(['a', 'b', 'c'].map((slot) => windows.owns('long', slot, 300))).toStrictEqual([
      false,
      true,
      true,
    ]);
    windows.keep('long', 1, 1100);
    expect(windows.owns('long', 'c', 1100)).toBe(true);
    windows.keep('long', 0, 1100);
    expect(windows.count('long', 1100)).toBe(0);
  });

  it('[HVQ-129] a smaller number of lanes drops the windows of the slots with no waiting rerun first, and then the oldest of the others (valid, invalid)', () => {
    const windows = followWindow(1000);
    for (const slot of ['a', 'b', 'c']) windows.open('long', slot, 0);
    windows.keep('long', 2, 1, ['a', 'c']);
    expect(windows.slots('long', 1)).toStrictEqual(['a', 'c']);
    windows.keep('long', 1, 1, ['a', 'c']);
    expect(windows.slots('long', 1)).toStrictEqual(['c']);
    windows.keep('long', 0, 1, ['c']);
    expect(windows.slots('long', 1)).toStrictEqual([]);
  });

  it('[HVQ-88] a window of 0 milliseconds never opens (invalid)', () => {
    const windows = followWindow(0);
    windows.open('long', 'a', 0);
    expect(windows.owns('long', 'a', 0)).toBe(false);
    expect(windows.count('long', 0)).toBe(0);
    const negative = followWindow(-5);
    negative.open('long', 'a', 0);
    expect(negative.count('long', 0)).toBe(0);
  });
});

describe('short jobs and the follow window: unit tests generated from this BDD description: Given a heavy queue with a follow window and lanes for long and short jobs, When short jobs end well while other short jobs wait, Then the short jobs keep the full short width with and without open long windows, a long follow-on run still gets its reserved lane, and a short window never opens (HVQ-96 to HVQ-99)', () => {
  const shortRequest = (slot: string, follows = false): HeavyRequest => ({
    kind: 'prepare',
    slot,
    issue: 7,
    label: `${slot}-install`,
    ...(follows ? { follows: true } : {}),
  });

  it('[HVQ-96] short jobs that end well free their lanes at once, so the next short jobs of other slots start after one poll (valid)', async () => {
    const rig = rigOf(1, WINDOW, 3);
    const first = ['a', 'b', 'c'].map(async (slot) =>
      run(rig.queue.run(shortRequest(slot), NEVER, rig.sleeping(1000))),
    );
    await rig.tick(0);
    await rig.tick(1000);
    await Promise.all(first);
    expect(rig.queue.spare?.('short')).toBe(true);
    const next = ['d', 'e', 'f'].map(async (slot) =>
      run(rig.queue.run(shortRequest(slot), NEVER, rig.sleeping(1000))),
    );
    await rig.tick(POLL);
    expect(['d', 'e', 'f'].flatMap((slot) => rig.started(slot))).toHaveLength(3);
    await rig.tick(1000);
    expect((await Promise.all(next)).map((result) => result.kind)).toStrictEqual([
      'ok',
      'ok',
      'ok',
    ]);
  });

  it('[HVQ-97] an open long window takes no short lane, and the long follow-on run still starts before a waiting long job (valid)', async () => {
    const rig = rigOf(1, WINDOW, 2);
    const long = run(rig.queue.run(request('a'), NEVER, rig.sleeping(1000)));
    await rig.tick(0);
    await rig.tick(1000);
    await long;
    const waiting = run(rig.queue.run(request('b'), NEVER, rig.sleeping(5)));
    const shorts = ['c', 'd'].map(async (slot) =>
      run(rig.queue.run(shortRequest(slot), NEVER, rig.sleeping(5))),
    );
    await rig.tick(POLL);
    expect(['c', 'd'].flatMap((slot) => rig.started(slot))).toHaveLength(2);
    expect(rig.started('b')).toHaveLength(0);
    const follow = run(rig.queue.run(request('a', true), NEVER, rig.sleeping(5)));
    await rig.tick(0);
    expect(rig.started('a')).toHaveLength(2);
    await rig.tick(5);
    await follow;
    await Promise.all(shorts);
    await rig.tick(WINDOW);
    await rig.tick(POLL);
    await rig.tick(5);
    expect((await waiting).kind).toBe('ok');
  });

  it('[HVQ-98] a short job with the flag follows opens no window either (invalid)', async () => {
    const rig = rigOf(1, WINDOW, 1);
    const first = run(rig.queue.run(shortRequest('a', true), NEVER, rig.sleeping(5)));
    await rig.tick(0);
    await rig.tick(5);
    await first;
    const next = run(rig.queue.run(shortRequest('b'), NEVER, rig.sleeping(5)));
    await rig.tick(POLL);
    expect(rig.started('b')).toHaveLength(1);
    await rig.tick(5);
    expect((await next).kind).toBe('ok');
  });

  it('[HVQ-99] a window for the short group never opens (exceptional)', () => {
    const windows = followWindow(1000);
    windows.open('short', 'a', 0);
    expect(windows.owns('short', 'a', 1)).toBe(false);
    expect(windows.slots('short', 1)).toStrictEqual([]);
    expect(windows.count('short', 1)).toBe(0);
  });
});
