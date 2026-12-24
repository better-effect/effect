import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { SlotRecord } from '@better-effect/zf-model';
import { sampleKnowledge, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext, LoopMemory } from '../src/loop-context.ts';
import { healthStep } from '../src/loop-work.ts';
import { MISSED_TICKS_LIMIT } from '../src/watch.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { WATCH_MEMORY } from './support/drive.ts';
import { quietSteps } from './support/quiet-steps.ts';

const ENDED = 'octo/mbp/mbp-worker-9@20261218T080000Z';
const RUN = sampleRun();

interface Rig {
  readonly parts: TestDeps;
  readonly memory: LoopMemory;
  readonly look: () => Promise<string | undefined>;
  readonly silent: () => number;
  readonly asked: () => number;
}

function rig(slots: readonly SlotRecord[]): Rig {
  const parts = testDeps({ steps: quietSteps(), state: sampleState({ slots }) });
  const memory = newMemory();
  const context: LoopContext = { ...parts, knowledge: sampleKnowledge() };
  return {
    parts,
    memory,
    look: async () => {
      const seen = await run(healthStep(context, memory), {}, { clock: parts.clock });
      return seen.kind === 'ok' ? seen.value : `the step ended with ${seen.kind}`;
    },
    silent: () => parts.log.events.filter((event) => event.event === 'core-silent').length,
    asked: () => parts.core.calls.filter((call) => call.method === 'answers').length,
  };
}

function note(memory: LoopMemory, runID: string, missedTicks: number): void {
  memory.watch.set(runID, { ...WATCH_MEMORY, missedTicks });
}

const running = sampleSlot({ phase: 'running', run: RUN });

describe('loop watch memory: unit tests generated from this BDD description: Given a watch memory for each run, When a run left its slot, Then its entry goes at the next look and its missed ticks ask the core nothing (ADWE-01); When a run that works misses its answers, Then the core is asked at each look and core-silent is logged one time while the count stands still, and again after the core answered in between (ADWE-02); When the run is in its finish, Then its old count is no sign of a silent core and its entry stays (ADWE-03); When the core gives no answer for the configured seconds, Then the look still names the core as down (ADWE-04)', () => {
  it('[ADWE-01] [regression] the entries of ended runs go, and their missed ticks give no event and no call to the core (valid)', async () => {
    const r = rig([running, sampleSlot({ slot: 'mbp-worker-2', phase: 'free' })]);
    note(r.memory, RUN.runId, 0);
    note(r.memory, ENDED, MISSED_TICKS_LIMIT);
    await r.look();
    await r.look();
    expect([...r.memory.watch.keys()]).toStrictEqual([RUN.runId]);
    expect(r.silent()).toBe(0);
    expect(r.asked()).toBe(0);
  });

  it('[ADWE-02] a run that works logs core-silent once for one silence, and again for the next silence (valid)', async () => {
    const r = rig([running]);
    note(r.memory, RUN.runId, MISSED_TICKS_LIMIT);
    await r.look();
    await r.look();
    await r.look();
    expect(r.silent()).toBe(1);
    expect(r.asked()).toBe(3);
    note(r.memory, RUN.runId, 0);
    await r.look();
    note(r.memory, RUN.runId, MISSED_TICKS_LIMIT);
    await r.look();
    expect(r.silent()).toBe(2);
  });

  it('[ADWE-03] a run in its finish keeps its entry, and its old count gives no event and no call (invalid)', async () => {
    const r = rig([sampleSlot({ phase: 'finishing', run: RUN })]);
    note(r.memory, RUN.runId, MISSED_TICKS_LIMIT);
    await r.look();
    expect(r.memory.watch.has(RUN.runId)).toBe(true);
    expect(r.silent()).toBe(0);
    expect(r.asked()).toBe(0);
  });

  it('[ADWE-04] [regression] a core that gives no answer is still named as down after the configured seconds, and an ended run does not hide it (exceptional)', async () => {
    const r = rig([running]);
    note(r.memory, RUN.runId, 1);
    note(r.memory, ENDED, MISSED_TICKS_LIMIT);
    r.parts.core.failAll('down');
    expect(await r.look()).toBeUndefined();
    await r.parts.clock.advance(r.parts.plan.config.breakers.coreDownSeconds * 1000);
    expect(await r.look()).toContain('does not answer: 1 missed ticks');
  });
});
