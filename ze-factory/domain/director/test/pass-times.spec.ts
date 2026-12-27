import { fakeClock, op, panic, run } from '@better-effect/kernel';
import { opMeter } from '@better-effect/zf-model';
import { describe, expect, it } from '@rstest/core';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext } from '../src/loop-context.ts';
import {
  noteClaimTimes,
  noteTickTimes,
  noteWalkStep,
  PASS_NOTE_MS,
  passMeter,
} from '../src/pass-times.ts';
import { build, claimOnce, drive } from './support/drive.ts';
import type { TestDeps } from './support/context.ts';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import type { Steps } from '../src/steps.ts';

function rig() {
  const clock = fakeClock({ now: 5000, sleep: 'virtual' });
  const parts = build({});
  const context: Pick<LoopContext, 'deps'> = { deps: { ...parts.deps, clock } };
  const memory = newMemory();
  memory.startedAt = 1000;
  const meter = opMeter(() => clock.now());
  const spend = (ms: number) =>
    op('spend')(async () => {
      await clock.advance(ms);
    });
  return { clock, parts, context, memory, meter, spend };
}

function eventsOf(parts: TestDeps, name: string): readonly unknown[] {
  return parts.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

describe('the times of a tick and of a claim walk: unit tests generated from this BDD description: Given a pass with timed steps, When it took a second or more, or when it claimed, Then one event has its start and the place of each step; When it was short, Then only the memory of the tick changes; Given the first claim walk, When a step of it ends, Then the start has a mark with the true start of the step', () => {
  it('[PTIM-01] a long tick is one event with the places of its steps (valid)', async () => {
    const { parts, context, memory, meter, spend } = rig();
    memory.tick = 3;
    await run(meter.timed('tick:core', spend(PASS_NOTE_MS)));
    noteTickTimes(context, memory, meter);
    expect(eventsOf(parts, 'tick-times')).toStrictEqual([
      {
        tick: 3,
        totalMs: 1000,
        from: 5000,
        steps: { 'tick:core': 1000 },
        spans: [['tick:core', 0, 1000]],
      },
    ]);
    expect(memory.tickNote).toMatchObject({ at: 5000, ms: 1000 });
  });

  it('[PTIM-02] a short tick and a short walk with no claim write nothing, and a short walk with a claim does (invalid, valid)', async () => {
    const { parts, context, memory, meter, spend } = rig();
    await run(meter.timed('claim:slots', spend(PASS_NOTE_MS - 1)));
    noteTickTimes(context, memory, meter);
    noteClaimTimes(context, meter, 0);
    expect(parts.log.events).toStrictEqual([]);
    expect(memory.tickNote.ms).toBe(PASS_NOTE_MS - 1);
    noteClaimTimes(context, meter, 1);
    expect(eventsOf(parts, 'claim-times')).toMatchObject([{ claimed: 1, totalMs: 999 }]);
  });

  it('[PTIM-03] the probe of the slots and the board of the first walk are marks of the start, each once, and another step is none (valid, invalid)', async () => {
    const { parts, context, memory, meter, spend } = rig();
    await run(meter.timed('claim:slots', spend(20)));
    noteWalkStep(context, memory, { meter, step: 'claim:slots' });
    noteWalkStep(context, memory, { meter, step: 'claim:slots' });
    await run(meter.timed('claim:board', spend(30)));
    noteWalkStep(context, memory, { meter, step: 'claim:board' });
    noteWalkStep(context, memory, { meter, step: 'claim:serve' });
    expect(eventsOf(parts, 'start-timing')).toStrictEqual([
      { step: 'slots-probed', ms: 4020, from: 5000 },
      { step: 'board-read', ms: 4050, from: 5020 },
    ]);
  });

  it('[PTIM-04] a step with no place starts with the walk (exceptional)', () => {
    const { parts, context, memory, meter } = rig();
    noteWalkStep(context, memory, { meter, step: 'claim:board' });
    expect(eventsOf(parts, 'start-timing')).toStrictEqual([
      { step: 'board-read', ms: 4000, from: 5000 },
    ]);
  });

  it('[PTIM-06] a clock that breaks gives the last time and does not throw (exceptional)', () => {
    let broken = false;
    const meter = passMeter({
      now: () => (broken ? panic(new Error('the clock broke')) : 7),
      sleep: async () => Promise.resolve(),
    });
    broken = true;
    meter.add('tick:launch', 0);
    expect([meter.startedAt, meter.totalMs()]).toStrictEqual([7, 0]);
  });

  it('[PTIM-05] in a real loop the first claim has the start of the walk, and the walk writes its times (valid)', async () => {
    const claim = claimOnce(sampleClaimed());
    const given: Parameters<Steps['claimForFreeSlots']>[0][] = [];
    const parts = build({
      claimForFreeSlots: (input) => {
        given.push(input);
        return claim(input);
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => eventsOf(parts, 'claim-times').length > 0)).toBe(true);
    expect(given[0]?.meter).toBeDefined();
    const steps = eventsOf(parts, 'start-timing');
    expect(steps).toContainEqual(expect.objectContaining({ step: 'walk-started' }));
    expect(steps).toContainEqual(
      expect.objectContaining({ step: 'first-claim', from: given[0]?.now }),
    );
  });
});
