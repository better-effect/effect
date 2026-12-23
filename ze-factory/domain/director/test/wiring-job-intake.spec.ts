import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import { sampleKnowledge, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { launchDepsOf, sessionDepsOf } from '../src/wiring-deps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { jobPortsOf } from '../src/wiring-jobs.ts';
import { stepsOf } from '../src/wiring.ts';
import { testDeps, testHeavy } from './support/context.ts';

const LIMITS_TEXT =
  '- `intake`: At most 20 pickable issues in plan. At least 2 for each active planner. At most 5 new ones in one pass of the sweep or of the triage.';

function portsOf(limitsText: string) {
  const base = testDeps({ state: sampleState({ slots: [sampleSlot({ role: 'triage' })] }) });
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({ limitsText }),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/work/effect/.git',
  };
  const steps = stepsOf(c);
  const session = sessionDepsOf(c, new Set<string>());
  return jobPortsOf(c, {
    session,
    launch: launchDepsOf(c, session),
    watch: steps.watchSlot,
    stand: steps.standOnBase,
  });
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<Result<A, E>> {
  return run(operation);
}

describe('wiring jobs intake: unit tests generated from this BDD description: Given the limits file of the knowledge and the board source of the loop, When the job ports are built, Then the intake port holds the numbers of the intake line, an intake line that is not valid gives no limits, and the board of the port is the board source of the loop (ADJI-01, ADJI-02, ADJI-03)', () => {
  it('[ADJI-01] the intake line gives the limit, the pass count and the count for each planner (valid)', () => {
    expect(portsOf(LIMITS_TEXT).intake.limits).toStrictEqual({
      limit: 20,
      perPlanner: 2,
      perPass: 5,
    });
  });

  it('[ADJI-02] a limits text with no intake line or a line with a word in place of a number gives no limits (invalid, exceptional)', () => {
    expect(portsOf('').intake.limits).toBeUndefined();
    expect(
      portsOf('- `intake`: At most many pickable issues in plan.').intake.limits,
    ).toBeUndefined();
  });

  it('[ADJI-03] the board of the port reads the board source of the loop and a failed read ends as a failure that the pass can read (valid, exceptional)', async () => {
    const found = await valueOf(portsOf(LIMITS_TEXT).intake.board(0));
    expect(found.kind).toBe('failure');
    if (found.kind !== 'failure') return panic(new Error('expected a failure'));
    expect(found.error.message).toBe('this world has no board');
    return undefined;
  });
});
