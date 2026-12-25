import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { NO_LIMIT, serialLock } from '@better-effect/zf-model';
import type { StartPlan } from '@better-effect/zf-model';
import { unsafeOf } from '@better-effect/zf-sessions';
import {
  sampleConfig,
  sampleKnowledge,
  samplePlan,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { launchDepsOf, sessionDepsOf } from '../src/wiring-deps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { jobFollowUpOf, jobPortsOf } from '../src/wiring-jobs.ts';
import { stepsOf } from '../src/wiring.ts';
import { testDeps, testHeavy } from './support/context.ts';

const LIMITS_TEXT =
  '- `intake`: At most 60 pickable issues in plan. At least 2 for each active planner. The room of one pass is 20 new ones in one pass of the triage, or 2 for each active planner when that is more, and never more than the first limit leaves. A pass of the sweep takes at most 5.';

function portsOf(limitsText: string, plan: Partial<StartPlan> = {}) {
  const base = testDeps({
    state: sampleState({ slots: [sampleSlot({ role: 'triage' })] }),
    plan,
  });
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

describe('wiring jobs intake: unit tests generated from this BDD description: Given the limits file of the knowledge and the board source of the loop, When the job ports are built, Then the intake port holds the numbers of the intake line, an intake line that is not valid gives no numbers, the board of the port is the board source of the loop, a worker slot may plan unless the run-wide stage flag leaves plan out, the intake config of the plan reaches the job config, and a result repair follow-up names the problems file and the unblock pass reaches the ports only with its key on (ADJI-01 to ADJI-07)', () => {
  it('[ADJI-01] the intake line gives the limit, the pass count and the count for each planner (valid)', () => {
    expect(portsOf(LIMITS_TEXT).intake.limits).toStrictEqual({
      limit: 60,
      perPlanner: 2,
      perPass: 20,
    });
  });

  it('[ADJI-02] a line with a word in place of a number gives no numbers, so the pass takes nothing, and a text with no intake line is no limit (invalid, exceptional)', () => {
    expect(portsOf('').intake.limits).toStrictEqual({
      limit: NO_LIMIT,
      perPlanner: NO_LIMIT,
      perPass: NO_LIMIT,
    });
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

  it('[ADJI-04] a worker slot may plan when the stage flag is absent or names plan, a job slot never may, and a flag without plan stops every worker (valid, invalid)', () => {
    const worker = sampleSlot({ role: 'worker' });
    const job = sampleSlot({ role: 'triage' });
    const open = portsOf(LIMITS_TEXT).intake.mayPlan;
    expect(open?.(worker)).toBe(true);
    expect(open?.(job)).toBe(false);
    const withPlan = portsOf(LIMITS_TEXT, { flags: { ...samplePlan().flags, states: ['plan'] } });
    expect(withPlan.intake.mayPlan?.(worker)).toBe(true);
    const without = portsOf(LIMITS_TEXT, { flags: { ...samplePlan().flags, states: ['red'] } });
    expect(without.intake.mayPlan?.(worker)).toBe(false);
  });

  it('[ADJI-05] the intake config of the plan reaches the job config, and a plan with no intake config leaves it out (valid, exceptional)', () => {
    const config = {
      ...sampleConfig(),
      intake: { runnerTakes: true, skipIdlePass: true, blockersFirst: true },
    };
    expect(portsOf(LIMITS_TEXT, { config }).intake.blockersFirst).toBe(true);
    expect(portsOf(LIMITS_TEXT, { config }).config.intake).toStrictEqual({
      runnerTakes: true,
      skipIdlePass: true,
      blockersFirst: true,
    });
    const { intake, ...bare } = sampleConfig();
    expect(intake).toStrictEqual({
      runnerTakes: false,
      skipIdlePass: false,
      blockersFirst: false,
    });
    expect(portsOf(LIMITS_TEXT, { config: bare }).intake.blockersFirst).toBe(false);
    expect(portsOf(LIMITS_TEXT, { config: bare }).config.intake).toBeUndefined();
  });

  it('[ADJI-07] the job ports carry the unblock pass only when stall.unblock is on, with its count and no time while no stall is told (valid, invalid, exceptional)', () => {
    const stall = { afterMinutes: 10, maxRuns: 2 };
    const portsWith = (unblock: { enabled: boolean; perPass: number }) =>
      portsOf(LIMITS_TEXT, { config: { ...sampleConfig(), stall: { ...stall, unblock } } });
    const on = portsWith({ enabled: true, perPass: 3 }).unblock;
    expect(on?.perPass).toBe(3);
    expect(on?.stalledAt()).toBeUndefined();
    expect(portsWith({ enabled: false, perPass: 3 })).not.toHaveProperty('unblock');
    expect(portsOf(LIMITS_TEXT)).not.toHaveProperty('unblock');
  });

  it('[ADJI-06] a nudge with no problems file is the nudge follow-up, one with a problems file is the refused follow-up, and its line is safe (valid, invalid, exceptional)', () => {
    const base = { slot: 'mbp-triage', runId: 'octo/mbp/mbp-triage@20261218T100000Z', nudge: 1 };
    const plain = jobFollowUpOf({ ...base, resultFile: '/run/result.json' });
    expect(plain.kind).toBe('nudge');
    const refused = jobFollowUpOf({
      ...base,
      resultFile: '/run/result.json',
      problemsFile: '/run/result-problems.md',
    });
    expect(refused).toStrictEqual({
      kind: 'refused',
      runId: base.runId,
      round: 1,
      file: '/run/result-problems.md',
    });
    expect(unsafeOf(`file ${refused.kind === 'refused' ? refused.file : ''}`)).toStrictEqual([]);
    const spaced = jobFollowUpOf({ ...base, resultFile: '/r', problemsFile: '/a b"c' });
    expect(unsafeOf(`file ${spaced.kind === 'refused' ? spaced.file : ''}`)).toStrictEqual(['"']);
  });

  it('[ADJI-07] the report commands of a job run the tool from source, with the source condition before the file, as the self check of a run does (valid)', () => {
    const { workerReport, otelReport } = portsOf(LIMITS_TEXT).config;
    expect(workerReport.slice(0, 2)).toStrictEqual(['node', '--conditions=@better-effect/source']);
    expect(otelReport.slice(0, 2)).toStrictEqual(['node', '--conditions=@better-effect/source']);
    expect(workerReport).toHaveLength(3);
    expect(otelReport).toHaveLength(3);
    expect(workerReport.at(-1)).not.toBe(otelReport.at(-1));
  });
});
