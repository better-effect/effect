import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_SHA } from '@better-effect/zf-testkit';
import { readLedger } from '../src/effects.ts';
import type { PushPlan } from '../src/effect-types.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { writes } from './review-kit.ts';

const GATED = 'a'.repeat(40);
const MOVED_HEAD = 'b'.repeat(40);
const GAP: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-gap',
  bodyFile: 'bodies/0.md',
};
const PUSH: ResultEffect = { kind: 'push' };
const BACK: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'plan',
  row: 'red-to-plan',
};
const BODIES = { 'bodies/0.md': 'PLAN GAP: the plan misses a file.' };

function withPlan(bench: Bench, push: PushPlan | undefined): Bench {
  return push === undefined ? bench : { ...bench, input: { ...bench.input, push } };
}

function redBench(effects: readonly ResultEffect[], head: string = GATED): Bench {
  return seedBench({
    state: 'red',
    labels: ['stage:red'],
    effects,
    git: { head, remote: { 'issue-3562': head } },
  });
}

describe('push plan: unit tests generated from this BDD description: Given a push plan from the gate stage, When the plan is nothing-to-push, Then the push effect is marked done with no write and the effects around it run (NTP-01), and a restart writes nothing again (NTP-02); When the plan is gated and the head is the gated sha, Then the push sends that sha (PGH-01); When the head moved after the gates, Then the push is refused with a text that names both shas and no write is made (PGH-02); When no plan is given, Then the push sends HEAD as before (PGH-03)', () => {
  it('[NTP-01] a nothing-to-push plan posts the comment, marks the push done with no write and runs the swap (valid)', async () => {
    const bench = withPlan(redBench([GAP, PUSH, BACK]), { kind: 'nothing-to-push' });
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(bench.git.pushes).toStrictEqual([]);
    expect(writes(bench)).toStrictEqual(['postComment', 'swapLabel']);
    const ledger = await run(readLedger(bench.files.runs, bench.runDir));
    expect(
      ledger.kind === 'ok'
        ? ledger.value
            .filter((entry) => entry.index === 1)
            .map((entry) => [entry.phase, entry.kind])
        : [],
    ).toStrictEqual([['done', 'push']]);
  });

  it('[NTP-02] a restart after the skip writes nothing again (exceptional)', async () => {
    const bench = withPlan(redBench([GAP, PUSH, BACK]), { kind: 'nothing-to-push' });
    await runBench(bench, BODIES);
    const before = writes(bench).length;
    const again = await runBench(bench, BODIES);
    expect(again).toMatchObject({ kind: 'done' });
    expect(writes(bench)).toHaveLength(before);
    expect(bench.git.pushes).toStrictEqual([]);
  });

  it('[PGH-01] a gated plan with the head at the gated sha pushes that sha (valid)', async () => {
    const bench = withPlan(redBench([PUSH]), { kind: 'gated', sha: GATED });
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.git.pushes.map((push) => push.refspec)).toStrictEqual([
      `${GATED}:refs/heads/issue-3562`,
    ]);
  });

  it('[PGH-02] a gated plan with a head that moved is refused with both shas and no push (invalid)', async () => {
    const bench = withPlan(redBench([PUSH], MOVED_HEAD), { kind: 'gated', sha: GATED });
    expect(await runBench(bench)).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: `the worktree head moved after the gates passed: ${GATED} to ${MOVED_HEAD}. Stop every background process and write the result again.`,
    });
    expect(bench.git.pushes).toStrictEqual([]);
  });

  it('[PGH-03] no plan pushes HEAD as before, until the push goes by the gated sha (exceptional)', async () => {
    const bench = withPlan(redBench([PUSH], SAMPLE_SHA), undefined);
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.git.pushes.map((push) => push.refspec)).toStrictEqual([
      'HEAD:refs/heads/issue-3562',
    ]);
  });
});
