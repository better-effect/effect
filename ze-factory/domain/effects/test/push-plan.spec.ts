import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { readLedger } from '../src/effects.ts';
import type { PushPlan } from '../src/effect-types.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { openPull, writes } from './review-kit.ts';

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

describe('push plan: unit tests generated from this BDD description: Given a push plan from the gate stage, When the plan is nothing-to-push, Then the push effect is marked done with no write and the effects around it run (NTP-01), and a restart writes nothing again (NTP-02); When the plan is gated and the head is the gated sha, Then the push sends that sha (PGH-01); When the head moved after the gates, Then the push is refused with a text that names both shas and no write is made (PGH-02); When no plan is given or the order records no branch or the PR is in a fork, Then the push is a runner defect (PGH-03 to PGH-05); When the remote refuses, Then the effect is blocked with permission-denied (PGH-06); When the push fails with the word push-input-invalid, Then the run fails with a runner defect and no retry (PGH-07); When the word is remote-moved, Then the push is stale at once and sent once (PGH-08)', () => {
  it('[NTP-01] a nothing-to-push plan posts the comment, marks the push done with no write and runs the swap (valid)', async () => {
    const bench = withPlan(redBench([GAP, PUSH, BACK]), { kind: 'nothing-to-push' });
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(bench.git.shaPushes).toStrictEqual([]);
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
    expect(bench.git.shaPushes).toStrictEqual([]);
  });

  it('[PGH-01] a gated plan with the head at the gated sha pushes that sha to the recorded branch (valid)', async () => {
    const bench = redBench([PUSH]);
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.git.shaPushes).toStrictEqual([{ sha: GATED, branch: 'issue-3562' }]);
  });

  it('[PGH-02] a gated plan with a head that moved is refused with both shas and no push (invalid)', async () => {
    const bench = withPlan(redBench([PUSH], MOVED_HEAD), { kind: 'gated', sha: GATED });
    expect(await runBench(bench)).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: `the worktree head moved after the gates passed: ${GATED} to ${MOVED_HEAD}. Stop every background process and write the result again.`,
    });
    expect(bench.git.shaPushes).toStrictEqual([]);
  });

  it('[PGH-03] no plan is a runner defect: the push is not written (exceptional)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [PUSH],
      push: 'none',
    });
    expect(await runBench(bench)).toMatchObject({
      kind: 'failed',
      index: 0,
      cause: 'defect: push-not-gated',
    });
    expect(bench.git.shaPushes).toStrictEqual([]);
  });

  it('[PGH-04] a work order that records no branch is a runner defect (exceptional)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [PUSH],
      noWorktree: true,
    });
    expect(await runBench(bench)).toMatchObject({
      kind: 'failed',
      cause: 'defect: push-branch-not-recorded',
    });
    expect(bench.git.shaPushes).toStrictEqual([]);
  });

  it('[PGH-05] a PR whose head is in another repository is never pushed to (invalid)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [PUSH],
      pulls: [{ ...openPull(), headRepository: 'someone/fork' }],
      run: { pull: 7 },
    });
    expect(await runBench(bench)).toMatchObject({
      kind: 'failed',
      cause: 'defect: push-branch-not-recorded',
    });
    expect(bench.git.shaPushes).toStrictEqual([]);
  });

  it('[PGH-05B] a PR whose head repository differs from this one only by letter case is this repository: the push goes on, and another name still stops it (valid, invalid)', async () => {
    const same = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [PUSH],
      pulls: [{ ...openPull(), headRepository: SAMPLE_REPOSITORY.toUpperCase() }],
      run: { pull: 7 },
    });
    expect(await runBench(same)).toMatchObject({ kind: 'done' });
    expect(same.git.shaPushes).toHaveLength(1);
    const other = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [PUSH],
      pulls: [{ ...openPull(), headRepository: `${SAMPLE_REPOSITORY}-fork`.toUpperCase() }],
      run: { pull: 7 },
    });
    expect(await runBench(other)).toMatchObject({ cause: 'defect: push-branch-not-recorded' });
    expect(other.git.shaPushes).toStrictEqual([]);
  });

  it('[PGH-06] a push that the remote refuses is permission-denied and blocked, and the sha is sent once (invalid)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [PUSH],
      git: { remote: { 'issue-3562': 'f'.repeat(40) } },
    });
    bench.git.failNext('pushSha', '! [remote rejected] x -> issue-3562 (hook declined)');
    expect(await runBench(bench)).toMatchObject({ kind: 'blocked', cause: 'permission-denied' });
    expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
  });

  it('[PGH-07] a push with the word push-input-invalid is a runner defect: failed, one push, no retry wait (invalid)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [PUSH],
      git: { remote: { 'issue-3562': 'f'.repeat(40) } },
    });
    bench.git.failNext('pushSha', '', 'push-input-invalid');
    expect(await runBench(bench)).toMatchObject({
      kind: 'failed',
      cause: 'defect: push-input-invalid',
    });
    expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
  });

  it('[PGH-08] a push whose error word is remote-moved with a porcelain stdout in stderr is stale at once, and the sha is sent once (exceptional)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [PUSH],
      git: { remote: { 'issue-3562': 'f'.repeat(40) } },
    });
    bench.git.failNext('pushSha', '', 'remote-moved');
    expect(await runBench(bench)).toMatchObject({ kind: 'failed', cause: 'stale' });
    expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
  });
});
