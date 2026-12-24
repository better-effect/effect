import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { DEFAULT_TUNING, holdPolicyOf, startedHold } from '@better-effect/zf-model';
import type { ResultEffect, RunnerHoldCause } from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_SHA, SAMPLE_TIME } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/0.md';
const CAUSES: readonly RunnerHoldCause[] = ['environment', 'tracker-down', 'git-remote-down'];
const PLAN_HANDOFF: readonly ResultEffect[] = [
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: BODY },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
];
const PLAN_BODIES = { [BODY]: 'PLAN READY round=1 planner=claude model=claude-sonnet-5-5' };
const RULES: readonly ExecRule[] = [
  { match: ['git', 'rev-list'] },
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
        .map((step) => `${step}  1.0s  ok`)
        .join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];
const HANDED_OFF = { outcome: 'handed-off', releaseReason: 'handoff' } as const;
const PLAN: FinishSeed = { state: 'plan', effects: PLAN_HANDOFF, result: HANDED_OFF };
const GREEN: FinishSeed = {
  state: 'green',
  effects: GREEN_HANDOFF,
  result: HANDED_OFF,
  rules: RULES,
  git: {
    remote: { 'origin/main': 'm'.repeat(40), 'issue-3562': 'a'.repeat(40) },
    own: [SAMPLE_SHA],
    head: SAMPLE_SHA,
    ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
  },
};

async function held(
  seed: FinishSeed,
  bodies: Readonly<Record<string, string>>,
): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, bodies);
  const now = SAMPLE_TIME;
  await run(
    updateHolds(bench.cell, () =>
      CAUSES.flatMap((cause) =>
        startedHold([], {
          scope: 'runner',
          cause,
          evidence: 'seed',
          now,
          policy: holdPolicyOf(DEFAULT_TUNING.breakers, 'runner', cause),
        }),
      ),
    ),
  );
  return bench;
}

function causesOf(bench: FinishBench): readonly string[] {
  return holdsOf(bench.cell.get()).map((record) => record.cause);
}

describe('the runner holds that a good end lifts: unit tests generated from this BDD description: Given the waiting runner holds environment, tracker-down and git-remote-down, When a run hands off, Then a run with a worktree lifts all three, because it read and wrote the remote (FHL-01), and a plan run with no worktree lifts environment and tracker-down and leaves git-remote-down to its probe (FHL-02)', () => {
  it('[FHL-01] a green hand-off, a run with a worktree and a push, lifts the three holds (valid)', async () => {
    const bench = await held(GREEN, GREEN_READY_BODIES);
    expect(bench.cell.get().slots[0]?.run?.worktree).not.toBeNull();
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(causesOf(bench)).toStrictEqual([]);
  });

  it('[FHL-02] [regression] a plan hand-off, a run with no worktree, leaves the hold git-remote-down (invalid)', async () => {
    const bench = await held({ ...PLAN, run: { worktree: null } }, PLAN_BODIES);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(causesOf(bench)).toStrictEqual(['git-remote-down']);
  });
});
