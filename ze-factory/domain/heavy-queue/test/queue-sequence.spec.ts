import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Exec } from '@better-effect/zf-ports';
import { fakeExec, fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';
import { sequences } from '../src/queue-sequence.ts';
import { aheadOf, emptyQueue, enqueue } from '../src/queue-state.ts';
import type { HeavyRequest } from '../src/queue-state.ts';
import { queuedExec } from '../src/queued-exec.ts';

const GAP = 1000;

function request(slot: string, label: string, sequence?: object): HeavyRequest {
  return {
    kind: 'prepare',
    slot,
    issue: 7,
    label,
    ...(sequence === undefined ? {} : { sequence }),
  };
}

describe('order of the sequences: unit tests generated from this BDD description: Given slots that run a sequence of heavy steps and queue each step after the one before, When the lane frees, Then the waiting step of the oldest sequence goes first, a job with no sequence keeps first in first out, a sequence that was idle longer than the gap starts anew, a step of the owner that queues anew keeps the start of its sequence, and every queued exec call has its own sequence (HVQ-90 to HVQ-95)', () => {
  it('[HVQ-90] the sequence book gives one start to the steps of a sequence, a new start after the gap, none without a sequence, and a touch keeps it alive (valid, invalid)', () => {
    const chains = sequences(GAP);
    const one = {};
    expect(chains.enter(undefined, 0)).toBeUndefined();
    expect(chains.enter(one, 100)).toBe(100);
    expect(chains.enter(one, 600)).toBe(100);
    chains.touch(one, 1500);
    expect(chains.enter(one, 2400)).toBe(100);
    expect(chains.enter(one, 2400 + GAP + 1)).toBe(2400 + GAP + 1);
    chains.touch(undefined, 0);
    chains.touch({}, 0);
  });

  it('[HVQ-91] the jobs ahead count puts a step of an older sequence in front of a plain job that queued earlier, and plain jobs keep their arrival order (valid)', () => {
    const plainOne = enqueue(emptyQueue(), request('b', 'b1'), 100, 'short');
    const plainTwo = enqueue(plainOne.state, request('c', 'c1'), 200, 'short');
    const old = enqueue(plainTwo.state, request('a', 'a2', {}), 300, 'short', 50);
    expect(aheadOf(old.state, old.job.id)).toBe(0);
    expect(aheadOf(old.state, plainOne.job.id)).toBe(1);
    expect(aheadOf(old.state, plainTwo.job.id)).toBe(2);
  });

  it('[HVQ-92] a slot that queues its next step goes before the steps that other slots queued before it when its sequence is older (valid)', async () => {
    const clock = fakeClock();
    const log = fakeLog();
    const queue = heavyQueue(
      { clock, log, lanes: memoryLanes(1), shortLanes: memoryLanes(1), pid: 1, home: '/h' },
      { width: 1, shortWidth: 1, slowWaitMs: 600_000, pollMs: 500, beatMs: 1_000_000 },
    );
    const sleeping = (ms: number): Op<string> =>
      op('sleeping')(async () => {
        await clock.sleep(ms);
        return 'v';
      });
    const never = (): boolean => false;
    const chain = {};
    const first = run(queue.run(request('a', 'a1', chain), never, sleeping(1000)));
    await clock.advance(0);
    await clock.advance(100);
    const b = run(queue.run(request('b', 'b1', {}), never, sleeping(1000)));
    const c = run(queue.run(request('c', 'c1', {}), never, sleeping(1000)));
    await clock.advance(0);
    await clock.advance(900);
    await first;
    const second = run(queue.run(request('a', 'a2', chain), never, sleeping(1000)));
    for (let step = 0; step < 20; step += 1) {
      await clock.advance(500);
      await clock.advance(0);
    }
    await Promise.all([second, b, c]);
    const order = log.events
      .filter((event) => event.event === 'heavy-started')
      .map((event) => event.slot);
    expect(order).toStrictEqual(['a', 'a', 'b', 'c']);
  });

  it('[HVQ-93] two queued exec wrappers send two different sequence marks and one wrapper sends one mark (valid, exceptional)', async () => {
    const seen: (object | undefined)[] = [];
    const spy = {
      run: <A, E>(asked: HeavyRequest, _cancelled: () => boolean, work: Op<A, E>) => {
        seen.push(asked.sequence);
        return op<{ errors: E }>('spy')(async (ctx) => {
          const value = await ctx.use(work);
          return { kind: 'ran' as const, value, waitMs: 0, runMs: 0 };
        });
      },
      waitingSince: () => undefined,
    };
    const exec = fakeExec([{ match: ['pnpm'] }]);
    const owner = { kind: 'gate' as const, slot: 'one', issue: 7, cancelled: () => false };
    const first = queuedExec(spy, owner, exec);
    const second = queuedExec(spy, owner, exec);
    const heavy = { command: 'pnpm', args: [], timeout: 10, heavy: true };
    await run(first(heavy));
    await run(first(heavy));
    await run(second(heavy));
    expect(seen[0]).toBeDefined();
    expect(seen[0]).toBe(seen[1]);
    expect(seen[2]).not.toBe(seen[0]);
  });
});

describe('order of the recovered runs: unit tests generated from this BDD description: Given a queue that a restart made new and runs with the time of their claim, When the runs of the runner before and new runs queue their jobs, Then a run that was claimed before the queue opened keeps the place of its claim and goes before the new runs, a run that was claimed later keeps the order of its sequence, and a claim time that is no date is left out (HVQ-100 to HVQ-103)', () => {
  const OPENED = 100_000;
  const iso = (ms: number): string => new Date(ms).toISOString();

  function restarted() {
    const clock = fakeClock({ now: OPENED });
    const log = fakeLog();
    const queue = heavyQueue(
      { clock, log, lanes: memoryLanes(1), shortLanes: memoryLanes(1), pid: 1, home: '/h' },
      { width: 1, shortWidth: 1, slowWaitMs: 600_000, pollMs: 500, beatMs: 1_000_000 },
    );
    const exec: Exec = () =>
      op('sleeping-exec')(async () => {
        await clock.sleep(100);
        return { code: 0, stdout: '', stderr: '' };
      });
    const asks = async (slot: string, claimedAt: string | undefined): Promise<string> => {
      const owner = { kind: 'gate' as const, slot, issue: 7, claimedAt, cancelled: () => false };
      const wrapped = queuedExec(queue, owner, exec);
      const done = await run(wrapped({ command: 'pnpm', args: [slot], timeout: 1000 }));
      return done.kind;
    };
    const orderOf = async (
      runs: readonly (readonly [string, string | undefined])[],
    ): Promise<readonly (string | undefined)[]> => {
      const all: Promise<string>[] = [];
      for (const [slot, claimedAt] of runs) {
        all.push(asks(slot, claimedAt));
        await clock.advance(10);
      }
      for (let step = 0; step < 20; step += 1) await clock.advance(500);
      expect(await Promise.all(all)).toStrictEqual(runs.map(() => 'ok'));
      return log.events
        .filter((event) => event.event === 'heavy-started')
        .map((event) => event.slot);
    };
    return { orderOf };
  }

  it('[HVQ-100] two recovered runs start before new runs that queued earlier, the older claim first (valid)', async () => {
    const order = await restarted().orderOf([
      ['busy', undefined],
      ['new', iso(OPENED + 5)],
      ['late', iso(OPENED - 1000)],
      ['early', iso(OPENED - 9000)],
    ]);
    expect(order).toStrictEqual(['busy', 'early', 'late', 'new']);
  });

  it('[HVQ-101] runs that were claimed after the queue opened keep the order in which they queued (valid)', async () => {
    const order = await restarted().orderOf([
      ['busy', undefined],
      ['b', iso(OPENED + 9)],
      ['a', iso(OPENED + 1)],
    ]);
    expect(order).toStrictEqual(['busy', 'b', 'a']);
  });

  it('[HVQ-102] a claim at the very start of the queue is no recovered run (invalid)', async () => {
    const order = await restarted().orderOf([
      ['busy', undefined],
      ['b', undefined],
      ['a', iso(OPENED)],
    ]);
    expect(order).toStrictEqual(['busy', 'b', 'a']);
  });

  it('[HVQ-103] a claim time that is no date or empty is left out and the job keeps its place (exceptional)', async () => {
    const order = await restarted().orderOf([
      ['busy', undefined],
      ['b', 'no date'],
      ['a', ''],
    ]);
    expect(order).toStrictEqual(['busy', 'b', 'a']);
  });
});
