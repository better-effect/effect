import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { StartPlan } from '@better-effect/zf-model';
import type { JobSignals } from '@better-effect/zf-job-contract';
import type { BoardSource } from '@better-effect/zf-ports';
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

function portsOf(limitsText: string, plan: Partial<StartPlan> = {}, memory = newMemory()) {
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
    memory,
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

function boardOf(board: BoardSource['board'] | undefined): ReturnType<BoardSource['board']> {
  return board === undefined ? panic(new Error('the ports have no board')) : board(0);
}

const toldAt = (signals: JobSignals | undefined): number | undefined => signals?.stalledAt();

async function valueOf<A, E>(operation: Op<A, E>): Promise<Result<A, E>> {
  return run(operation);
}

describe('wiring jobs intake: unit tests generated from this BDD description: Given the plan of a runner and the board source of the loop, When the job ports are built, Then they hold the facts that each job reads and no port of one job, the board of the ports is the board source of the loop, the stall signal has no time while no stall is told, and a result repair follow-up names the problems file (ADJI-01, ADJI-03, ADJI-06 to ADJI-08)', () => {
  it('[ADJI-01] the ports hand a job the limits text, the config, the flags and the repository of the plan, and name no job (valid)', () => {
    const config = { ...sampleConfig(), intake: { runnerTakes: true, skipIdlePass: true } };
    const ports = portsOf(LIMITS_TEXT, { config });
    const { repository, flags } = samplePlan();
    expect(ports.facts).toStrictEqual({ repository, limitsText: LIMITS_TEXT, config, flags });
    expect(ports).not.toHaveProperty('intake');
    expect(ports).not.toHaveProperty('unblock');
  });

  it('[ADJI-08] the stall signal gives no time while no stall is told, and then the time of the told stall (valid, exceptional)', () => {
    const memory = newMemory();
    const { signals } = portsOf(LIMITS_TEXT, {}, memory);
    expect(signals).toHaveProperty('stalledAt');
    expect(toldAt(signals)).toBeUndefined();
    memory.candidates.stall.said = { at: 7, picture: '', roots: [] };
    expect(toldAt(signals)).toBe(7);
  });

  it('[ADJI-03] the board of the port reads the board source of the loop and a failed read ends as a failure that the pass can read (valid, exceptional)', async () => {
    const found = await valueOf(boardOf(portsOf(LIMITS_TEXT).board));
    expect(found.kind).toBe('failure');
    if (found.kind !== 'failure') return panic(new Error('expected a failure'));
    expect(found.error.message).toBe('this world has no board');
    return undefined;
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
