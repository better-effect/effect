import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeLog,
  fakeTracker,
  SAMPLE_REPOSITORY,
  SAMPLE_SHA,
  SAMPLE_TIME,
  sampleIssue,
  sampleKnowledge,
} from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { housekeepingStepOf } from '../src/housekeeping-steps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { prepareContextOf, runFilesFor, sessionDepsOf } from '../src/wiring-deps.ts';
import { finishDepsOf } from '../src/wiring-finish.ts';
import { housekeepingPortsOf } from '../src/wiring-housekeeping.ts';
import { WIP_SWEEP_LIMIT, wipSweepOf } from '../src/wip-sweep.ts';
import { testDeps, testHeavy } from './support/context.ts';

type IssueState = 'open' | 'closed';

function rigOf(states: Readonly<Record<number, IssueState>>, live: readonly number[] = []) {
  const issues = Object.entries(states).map(([number, state]) =>
    sampleIssue({ number: Number(number), state }),
  );
  const git = fakeGit({
    remote: {
      main: SAMPLE_SHA,
      'wip/feat/old-name': SAMPLE_SHA,
      ...Object.fromEntries(issues.map((issue) => [`wip/${String(issue.number)}`, SAMPLE_SHA])),
    },
  });
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', issues },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  const log = fakeLog();
  const memory = { after: 0 };
  const sweep = wipSweepOf({ git, tracker, log, live: () => live }, memory);
  const deleted = () =>
    git.calls
      .filter((call) => call.method === 'deleteRemoteRef')
      .map((call) => call.args[0])
      .map((ask) => JSON.stringify(ask));
  return { git, tracker, log, memory, sweep, deleted };
}

function dropOf(issue: number): string {
  return JSON.stringify({ ref: `refs/heads/wip/${String(issue)}`, sha: null });
}

function wiredOf(wipPush: boolean | undefined): WiringContext {
  const base = testDeps();
  const config = { ...base.plan.config, ...(wipPush === undefined ? {} : { wipPush }) };
  return {
    plan: { ...base.plan, config },
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

function partsOf(c: WiringContext): readonly boolean[] {
  const session = sessionDepsOf(c, new Set<string>());
  const prepare = prepareContextOf(c, {
    claimed: sampleClaimed(),
    base: { mainSha: SAMPLE_SHA, dirty: [], newerSelf: false },
    signal: { aborted: false },
  });
  return [
    finishDepsOf(c, { commonDir: c.commonDir, session }).wip !== undefined,
    prepare.wip === true,
    housekeepingPortsOf(c, runFilesFor(c)).wipSweep !== undefined,
  ];
}

describe('sweep of the wip branches: unit tests generated from this BDD description: Given branches wip/<issue> on the remote, When the director sweeps, Then it deletes the branch of a closed issue and keeps the one of an open issue and any other name (WIPS-01), it keeps the branch of a run that is live (WIPS-02), a read or a delete that fails stops no other branch (WIPS-03), a pass has a limit and the next pass goes on after it (WIPS-04), the full housekeeping pass runs it (WIPS-05), and only the key wipPush turns on the push, the input and the sweep (WIPS-06)', () => {
  it('[WIPS-01] only the branch of the closed issue is deleted (valid)', async () => {
    const rig = rigOf({ 7: 'closed', 8: 'open' });
    expect((await run(rig.sweep())).kind).toBe('ok');
    expect(rig.deleted()).toStrictEqual([dropOf(7)]);
    expect(rig.log.events).toMatchObject([
      { event: 'wip-branch-deleted', detail: { issue: 7, how: 'deleted' } },
    ]);
  });

  it('[WIPS-02] a closed issue with a live run keeps its branch (invalid)', async () => {
    const rig = rigOf({ 7: 'closed' }, [7]);
    await run(rig.sweep());
    expect(rig.deleted()).toStrictEqual([]);
  });

  it('[WIPS-03] an issue that cannot be read and a delete that fails leave the other branches to the pass (exceptional)', async () => {
    const rig = rigOf({ 7: 'closed', 8: 'closed', 9: 'closed' });
    rig.tracker.failNext('issue', 'outage');
    rig.git.failNext('deleteRemoteRef', '', 'claim-ref-unsent');
    await run(rig.sweep());
    expect(rig.deleted()).toStrictEqual([dropOf(8), dropOf(9)]);
    expect(rig.log.events).toMatchObject([
      { event: 'wip-branch-kept', detail: { issue: 8, why: 'claim-ref-unsent' } },
      { event: 'wip-branch-deleted', detail: { issue: 9 } },
    ]);
  });

  it('[WIPS-04] a pass reads a limited number of issues, and the next one starts after the last (valid)', async () => {
    const many = Array.from({ length: WIP_SWEEP_LIMIT + 1 }, (_, at) => at + 1);
    const rig = rigOf(Object.fromEntries(many.map((issue) => [issue, 'open' as const])));
    await run(rig.sweep());
    expect(rig.memory.after).toBe(WIP_SWEEP_LIMIT);
    await run(rig.sweep());
    const read = rig.tracker.calls.filter((call) => call.method === 'issue');
    expect(read[WIP_SWEEP_LIMIT]?.args[0]).toBe(WIP_SWEEP_LIMIT + 1);
  });

  it('[WIPS-05] the full housekeeping pass runs the sweep, and one that fails is named (valid, exceptional)', async () => {
    const c = wiredOf(true);
    const ports = housekeepingPortsOf(c, runFilesFor(c));
    const step = housekeepingStepOf(ports, { fullAt: undefined });
    const good = await run(step({ now: SAMPLE_TIME }));
    expect(good.kind === 'ok' ? Object.keys(good.value.steps) : []).toContain('wipBranches');
    const rig = rigOf({ 7: 'closed' });
    rig.git.failNext('remoteRefs', '', 'no network');
    const broken = housekeepingStepOf({ ...ports, wipSweep: rig.sweep }, { fullAt: undefined });
    const bad = await run(broken({ now: SAMPLE_TIME }));
    expect(bad.kind === 'ok' ? bad.value.failed : []).toContain('wip-branches');
  });

  it('[WIPS-06] the key on turns on all three parts, and the key off or missing turns on none (valid, invalid)', () => {
    expect(partsOf(wiredOf(true))).toStrictEqual([true, true, true]);
    expect(partsOf(wiredOf(false))).toStrictEqual([false, false, false]);
    expect(partsOf(wiredOf(undefined))).toStrictEqual([false, false, false]);
  });
});
