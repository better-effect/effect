import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import { sampleKnowledge, samplePlan } from '@better-effect/zf-testkit';
import { candidateRig, redIssue, WIP_TEXT } from '@better-effect/zf-claims/testkit';
import { newMemory } from '../src/loop-context.ts';
import type { LoopDeps, WiringContext } from '../src/loop-context.ts';
import { stepsOf } from '../src/wiring.ts';
import type { Steps } from '../src/steps.ts';
import { testDeps, testHeavy } from './support/context.ts';

const WAIT = 301_000;

function stepsOfRig(
  over: { readonly own?: boolean; readonly programFound?: LoopDeps['programFound'] } = {},
): {
  readonly steps: Steps;
  readonly refs: () => readonly string[];
  readonly now: number;
  readonly advance: (ms: number) => Promise<void>;
  readonly untrusted: () => boolean;
} {
  const r = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
  const base = testDeps({ state: r.cell.get() });
  const memory = newMemory();
  memory.candidates.own.untrusted = over.own ?? false;
  const context: WiringContext = {
    plan: samplePlan({ login: r.cell.get().login, repository: r.cell.get().repository }),
    deps: {
      ...base.deps,
      clock: r.clock,
      board: () => r.ports.source,
      ...(over.programFound === undefined ? {} : { programFound: over.programFound }),
    },
    core: r.core,
    tracker: r.tracker,
    git: r.git,
    cell: r.cell,
    knowledge: { ...sampleKnowledge(), limits: r.ports.limits, limitsText: WIP_TEXT },
    lock: serialLock(),
    heavy: testHeavy(base),
    memory,
    commonDir: '/clone/.git',
  };
  return {
    steps: stepsOf(context),
    refs: () => r.tracker.refs(),
    now: r.clock.now(),
    advance: async (ms) => r.clock.advance(ms),
    untrusted: () => memory.candidates.own.untrusted,
  };
}

describe('wiring claim: unit tests generated from this BDD description: Given the real claims behind the claim step of the loop, When the loop passes keepGoing and the runner has read its own claim back as untrusted, Then a keepGoing that says no takes no item, one that says yes claims, and an untrusted own marker keeps every slot from claiming again', () => {
  it('[ADLP-47] the claim step of the wiring hands keepGoing to the claims: no gives no claim and no ref, yes claims an item (valid, invalid)', async () => {
    const stopped = stepsOfRig();
    const never = await run(
      stopped.steps.claimForFreeSlots({ now: stopped.now, exclude: [], keepGoing: () => false }),
    );
    expect(never.kind === 'ok' ? never.value.claimed : undefined).toStrictEqual([]);
    expect(stopped.refs()).toStrictEqual([]);
    const going = stepsOfRig();
    const yes = await run(
      going.steps.claimForFreeSlots({ now: going.now, exclude: [], keepGoing: () => true }),
    );
    expect(
      yes.kind === 'ok' ? yes.value.claimed.map((claimed) => claimed.issue) : [],
    ).toStrictEqual([7]);
    expect(going.refs()).toHaveLength(1);
  });

  it('[ADLP-48] a runner that read its own claim marker back as untrusted claims nothing in the next ticks, and the tick still returns a value (exceptional)', async () => {
    const rig = stepsOfRig({ own: true });
    const result = await run(rig.steps.claimForFreeSlots({ now: rig.now, exclude: [] }));
    expect(result.kind === 'ok' ? result.value.claimed : undefined).toStrictEqual([]);
    expect(rig.refs()).toStrictEqual([]);
    expect(rig.untrusted()).toBe(true);
  });

  it('[ADLP-98] with a program lookup that finds nothing, a red claim is refused with no ref at the first check, and the second check a tick later is fatal with the runner fault (invalid)', async () => {
    const none: LoopDeps['programFound'] = () => async () => Promise.resolve(ok(false));
    const rig = stepsOfRig({ programFound: none });
    const first = await run(rig.steps.claimForFreeSlots({ now: rig.now, exclude: [] }));
    expect(first.kind === 'ok' ? first.value.fatal : 'no answer').toBeUndefined();
    expect(first.kind === 'ok' ? first.value.claimed : undefined).toStrictEqual([]);
    expect(rig.refs()).toStrictEqual([]);
    await rig.advance(WAIT);
    const second = await run(rig.steps.claimForFreeSlots({ now: rig.now + WAIT, exclude: [] }));
    expect(second.kind === 'ok' ? second.value.fatal : undefined).toBe('runner-fault');
    expect(rig.refs()).toStrictEqual([]);
  });
});
