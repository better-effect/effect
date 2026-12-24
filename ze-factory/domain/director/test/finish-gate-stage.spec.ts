import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import type { ResultEffect } from '@better-effect/zf-model';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';

const toReview: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'red-review',
  row: 'red-handoff-swap-repair',
};
const backToPlan: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'plan',
  row: 'red-to-plan',
};
const planGap: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-gap',
  bodyFile: 'bodies/0.md',
};

const BLOCKED_EFFECTS: readonly ResultEffect[] = [
  { kind: 'comment', on: 'issue', marker: 'question', bodyFile: 'bodies/question.md' },
  { kind: 'add-label', label: 'wait:owner' },
];
const QUESTION_BODY = {
  'bodies/question.md': 'QUESTION: the gate preflight fails on a file that I did not change.',
};

describe('the gate stage: unit tests generated from this BDD description: Given a result with a push and a plan-gap hand-off, or a write run whose record holds no target branch, When the finish reaches the gate stage, Then the run ends as a defect, no gate runs and nothing is pushed (GST-01, GST-02), a write run with a branch goes through the gates (GST-03, GST-04), and a gate-tool-fault keeps the worktree and the commits, pushes nothing and gives the model no round (GST-05)', () => {
  it('[GST-01] a plan-gap hand-off with a push is refused as a result problem before the gates: a round, no gate run and no push (invalid)', async () => {
    const seed: FinishSeed = {
      state: 'red',
      effects: [{ kind: 'push' }, planGap, backToPlan],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, { 'bodies/0.md': 'The plan has a gap.' });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines[0]).toContain(
      'a plan gap hands unfinished work back: add no push',
    );
    expect(bench.exec.calls.some((call) => call.args[0] === 'preflight')).toBe(false);
    expect(bench.git.calls.map((call) => call.method)).not.toContain('pushSha');
  });

  it('[GST-02] a write run whose record holds no target branch ends as a defect before any gate and any push (invalid)', async () => {
    const seed: FinishSeed = {
      state: 'red',
      run: { targetBranch: '' },
      effects: [{ kind: 'push' }, toReview],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '').toContain(
      'cause: defect: the run records no branch for a push',
    );
    expect(bench.exec.calls.some((call) => call.args[0] === 'preflight')).toBe(false);
    expect(bench.git.calls.map((call) => call.method)).not.toContain('pushSha');
  });

  it('[GST-04] a detached write worktree with a recorded target branch reaches the gates and the gates use the target branch (valid)', async () => {
    const seed: FinishSeed = {
      state: 'green',
      run: {
        worktree: {
          path: WORKTREE,
          name: 'wt',
          branch: null,
          detached: true,
          scratch: false,
          madeByThisRun: true,
        },
      },
      effects: [...GREEN_HANDOFF],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, GREEN_READY_BODIES);
    await runFinish(bench);
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '').not.toContain(
      'the run records no branch',
    );
    const calls = bench.git.calls.filter((call) => call.method === 'remoteHead');
    expect(calls.map((call) => call.args[0])).toContain('issue-3562');
  });

  it('[GST-03] a write run with a recorded branch reaches the gates and is not a defect (valid)', async () => {
    const seed: FinishSeed = {
      state: 'red',
      effects: [{ kind: 'push' }, toReview],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    await runFinish(bench);
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '').not.toContain(
      'the run records no branch',
    );
    expect(bench.exec.calls.length).toBeGreaterThan(0);
  });

  it('[GST-05] a gate-tool-fault keeps the worktree, keeps the commits, pushes nothing and ends the run as failed with the fault as its cause (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'green',
      effects: [...GREEN_HANDOFF],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, GREEN_READY_BODIES);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    const body = bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
    expect(body).toContain('cause: gate-tool-fault: clean-room: the tool is missing');
    expect(body).toContain(`worktree kept: ${WORKTREE} (commits are not pushed)`);
    const methods = bench.git.calls.map((call) => call.method);
    expect(methods).not.toContain('removeWorktree');
    expect(methods).not.toContain('pushSha');
    expect(methods).not.toContain('push');
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[GST-05B] a remote that stays unreachable for the gate ends the run as gate-remote-unreachable, keeps the worktree, pushes nothing and gives the model no round (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'green',
      effects: [...GREEN_HANDOFF],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, GREEN_READY_BODIES);
    for (let at = 0; at < 5; at += 1) {
      bench.git.failNext('remoteHead', 'fatal: unable to connect: Connection timed out');
    }
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    const body = bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
    expect(body).toContain('cause: gate-remote-unreachable: ');
    expect(body).not.toContain('gate-failed: gate-remote-unreachable');
    const methods = bench.git.calls.map((call) => call.method);
    expect(methods).not.toContain('removeWorktree');
    expect(methods).not.toContain('pushSha');
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[GST-05C] a refused config of the main clone in a gate git call ends the run as a defect of the runner, with the worktree kept, nothing pushed and the runner drained (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'green',
      effects: [...GREEN_HANDOFF],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, GREEN_READY_BODIES);
    const refused = 'git-config-refused: main-clone: credential.helper';
    for (let at = 0; at < 2; at += 1) bench.git.failNext('remoteHead', refused, refused);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    const body = bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
    expect(body).toContain(`cause: defect: ${refused}`);
    expect(body).not.toContain('gate-failed: defect');
    const methods = bench.git.calls.map((call) => call.method);
    expect(methods).not.toContain('removeWorktree');
    expect(methods).not.toContain('pushSha');
  });

  it('[GST-06] a blocked result after a gate follow-up, with a question, wait:owner and no push, ends blocked and runs no gate (valid)', async () => {
    const seed: FinishSeed = {
      state: 'green',
      run: { gateRounds: 1 },
      effects: [...BLOCKED_EFFECTS],
      result: { outcome: 'blocked', releaseReason: 'blocked', cause: 'gate not mine: preflight' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, QUESTION_BODY);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'blocked' } });
    expect(bench.exec.calls.some((call) => call.args[0] === 'preflight')).toBe(false);
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.git.calls.map((call) => call.method)).not.toContain('pushSha');
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body)).toContainEqual(
      expect.stringContaining('QUESTION: the gate preflight fails'),
    );
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
  });

  it('[GST-07] the same blocked result with the kept push is refused at the intake with one clear follow-up, and no gate starts (invalid)', async () => {
    const seed: FinishSeed = {
      state: 'green',
      run: { gateRounds: 1 },
      effects: [{ kind: 'push' }, ...BLOCKED_EFFECTS],
      result: { outcome: 'blocked', releaseReason: 'blocked', cause: 'gate not mine: preflight' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, QUESTION_BODY);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join('\n')).toContain(
      'a blocked result has no push: remove it; the worktree is kept',
    );
    expect(bench.exec.calls.some((call) => call.args[0] === 'preflight')).toBe(false);
    expect(bench.git.calls.map((call) => call.method)).not.toContain('pushSha');
  });
});
