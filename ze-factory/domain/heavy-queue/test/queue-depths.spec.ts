import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { HeavyRequest } from '../src/queue-state.ts';
import { LIVE, POLL, rigOf } from './support/queue-rig.ts';

const NEVER = (): boolean => false;
const NARROW = { ...LIVE, width: 1, shortWidth: 1, staggerSeconds: 0 };
const IDLE = ['long', 'short', 'prepare'].map((group) => ({
  group,
  width: group === 'prepare' ? 0 : 1,
  running: 0,
  waiting: 0,
  oldestMs: 0,
}));

function prepareRequest(slot: string): HeavyRequest {
  return { kind: 'prepare', slot, issue: 7, label: `${slot}-install` };
}

describe('the depths of the heavy queue: unit tests generated from this BDD description: Given a queue with one lane, When nobody asks, Then each group tells its width and no job; When one job runs and one waits, Then the group tells both and the age of the oldest one; When a waiting job is dropped, Then the depths are those of an idle queue again', () => {
  it('[HVQ-93] the depths name each group with its width, its running and its waiting jobs and the age of the oldest one (valid)', async () => {
    const { queue, clock, sleeping } = rigOf(NARROW);
    expect(queue.depths?.()).toStrictEqual(IDLE);
    const first = run(queue.run(prepareRequest('one'), NEVER, sleeping(1000)));
    await clock.advance(0);
    const second = run(queue.run(prepareRequest('two'), NEVER, sleeping(1)));
    await clock.advance(400);
    const busy = queue.depths?.().filter((depth) => depth.running + depth.waiting > 0);
    expect(busy).toHaveLength(1);
    expect(busy?.[0]).toMatchObject({ running: 1, waiting: 1, oldestMs: 400 });
    await clock.advance(1000);
    await clock.advance(POLL);
    await clock.advance(1);
    expect([(await first).kind, (await second).kind]).toStrictEqual(['ok', 'ok']);
  });

  it('[HVQ-198] a waiting job that is dropped leaves the depths of an idle queue (exceptional)', async () => {
    const { queue, clock, sleeping } = rigOf(NARROW);
    const stop = { now: false };
    const first = run(queue.run(prepareRequest('one'), NEVER, sleeping(1000)));
    await clock.advance(0);
    const second = run(queue.run(prepareRequest('two'), () => stop.now, sleeping(1)));
    await clock.advance(POLL);
    stop.now = true;
    await clock.advance(1000);
    await clock.advance(POLL);
    expect((await first).kind).toBe('ok');
    expect(await second).toMatchObject({ kind: 'ok', value: { kind: 'dropped' } });
    expect(queue.depths?.()).toStrictEqual(IDLE);
  });
});
