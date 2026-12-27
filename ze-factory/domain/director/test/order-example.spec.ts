import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import { checkSequence } from '@better-effect/zf-effects';
import { allowedEffectsOf, tableOf } from '@better-effect/zf-process-rules';
import { sampleOrder } from '@better-effect/zf-testkit';
import { decodeResult, exampleBodiesOf, exampleResultOf } from '@better-effect/zf-work-order';
import { DIRTY_TEXT } from '../src/proposal-edit.ts';
import { reviewProblem } from '../src/proposal.ts';
import { WORKTREE, finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench } from '../src/testkit/finish-bench.ts';

const BASE = 'b'.repeat(40);
const COMMITTED = 'f'.repeat(40);
const HANDED_OFF: readonly WorkState[] = ['plan', 'plan-review', 'green'];
const PASSING = [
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

function commitsOf(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'commitStaged').length;
}

function committing(bench: FinishBench): FinishBench {
  const { git } = bench.deps;
  return {
    ...bench,
    deps: {
      ...bench.deps,
      git: {
        ...git,
        status: (cwd: string) =>
          commitsOf(bench) > 0 ? async () => Promise.resolve(ok([])) : git.status(cwd),
        head: () => async () => Promise.resolve(ok(commitsOf(bench) > 0 ? COMMITTED : BASE)),
        countCommits: (cwd: string, range: string) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : git.countCommits(cwd, range),
      },
    },
  };
}

async function finished(state: WorkState, keepChange: boolean) {
  const orderPatch = {
    workflow: { name: state === 'decide' ? 'Decision' : 'Features', expedited: false },
    worktree: { path: WORKTREE, branch: 'issue-3562', detached: false, baseSha: BASE },
  };
  const order = sampleOrder({ state, allowedEffects: allowedEffectsOf(state), ...orderPatch });
  const { change, ...rest } = exampleResultOf(order);
  const result = keepChange && change !== undefined ? { ...rest, change } : rest;
  const seed = {
    state,
    orderPatch,
    rules: PASSING,
    git: { head: BASE, status: [' M src/a.ts'] },
    resultText: JSON.stringify(result),
  };
  const bench = committing(finishBench(seed));
  const bodies = exampleBodiesOf(order).map((body) => [body.file, body.lines.join('\n')] as const);
  await prepareFiles(bench, seed, Object.fromEntries(bodies));
  const end = await runFinish(bench);
  return { bench, end, said: bench.followUps.map((each) => each.lines.join(' ')).join(' | ') };
}

describe('order-example: unit tests generated from this BDD description: Given the example result that a work order shows, When the director checks its evidence and the order of its effects, Then the example of each state passes, the same example with no verification is refused, and with changed files in the worktree the example of a code state is committed and no example is sent back for them', () => {
  const orders = WORK_STATE_NAMES.filter((state) => state !== 'decide').map((state) =>
    sampleOrder({
      state,
      workflow: { name: 'Features', expedited: false },
      allowedEffects: allowedEffectsOf(state),
    }),
  );

  it('[DOE-01] the example of each delivery state passes the evidence check and the check of the effect order (valid)', () => {
    for (const order of orders) {
      const result = exampleResultOf(order);
      expect(decodeResult(result), order.state).toStrictEqual(result);
      expect(reviewProblem(order, result), order.state).toBeUndefined();
      expect(
        checkSequence(result.effects, tableOf(), result, order.state),
        order.state,
      ).toStrictEqual([]);
    }
  });

  it('[DOE-02] the example with verification left out or blank is refused with the text that asks for it (invalid, exceptional)', () => {
    for (const order of orders) {
      const { verification, ...bare } = exampleResultOf(order);
      expect(verification).toBeDefined();
      for (const result of [bare, { ...bare, verification: '  ' }]) {
        expect(reviewProblem(order, result), order.state).toContain(
          'Describe the evidence in verification.',
        );
      }
    }
  });

  it('[DOE-03] with changed files the example of each state passes the intake and the proposal rules, a code state gets its commit, and the example of a plan, a plan review and a green state hands off (valid)', async () => {
    const ends = new Map<WorkState, unknown>();
    for (const state of WORK_STATE_NAMES) {
      const { bench, end, said } = await finished(state, true);
      expect(said, state).not.toContain(DIRTY_TEXT);
      expect(said, state).not.toContain('Your result file has');
      expect(commitsOf(bench), state).toBe(state === 'red' || state === 'green' ? 1 : 0);
      ends.set(state, end);
    }
    for (const state of HANDED_OFF) {
      expect(ends.get(state), state).toMatchObject({ summary: { outcome: 'handed-off' } });
    }
  });

  it('[DOE-04] the example of a code state with its change left out is sent back for the changed files (invalid)', async () => {
    for (const state of ['red', 'green'] as const) {
      const { bench, said } = await finished(state, false);
      expect(said, state).toContain(DIRTY_TEXT);
      expect(commitsOf(bench), state).toBe(0);
    }
  });
});
