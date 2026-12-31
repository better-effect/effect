import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const ISSUE = SAMPLE_ISSUE;
const BODY = 'bodies/0.md';
const SELF = ['node', '--conditions=@better-effect/source'];
const NOT_CLEAN_TEXT =
  'worker-report: not clean (/work/wt)\n  files not committed: 2\n    a.ts\n    b.ts';
const GAP_TEXT = 'PLAN GAP: the change needs a file that the plan does not list.';
const READY_TEXT = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const gapComment: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-gap',
  bodyFile: BODY,
};
const planGapSwap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'plan',
  row: 'red-to-plan',
};
const readyComment: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: BODY,
};
const forwardSwap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};

function selfRule(output: { code: number; stdout?: string; stderr?: string }) {
  return { match: SELF, output };
}

function backToPlan(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'red',
    effects: [gapComment, planGapSwap],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    ...patch,
  };
}

function forward(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [readyComment, forwardSwap],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    ...patch,
  };
}

async function finished(
  seed: FinishSeed,
  text: string,
): Promise<{ bench: FinishBench; end: Awaited<ReturnType<typeof runFinish>> }> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { [BODY]: text });
  const end = await runFinish(bench);
  return { bench, end };
}

function bodies(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(ISSUE).map((comment) => comment.body);
}

function released(bench: FinishBench): number {
  return bodies(bench).filter((body) => body.startsWith('RELEASED')).length;
}

function removedWorktree(bench: FinishBench): boolean {
  return bench.git.calls.some(
    (call) => call.method === 'removeWorktree' && call.args[0] === WORKTREE,
  );
}

function traceOf(bench: FinishBench): string {
  return bodies(bench).find((body) => body.startsWith('TRACE')) ?? '';
}

describe('finish self-check: unit tests generated from this BDD description: Given a run whose worktree is not clean and a self-check that prints its report on stderr, When the finish reads the check, Then the trace names the real reasons and never an empty list (FSC-01, FSC-02, FSC-03), and only the lines of the report with its known shapes count, so a node warning or a stack line is no reason (FSC-04, FSC-05); Given a result that moves the item back to plan for a plan gap, When the worktree is not clean, Then the claim is released, the worktree stays and the trace names the count of files (FSC-10, FSC-11); Given a hand-off forward or a done result with a tree that is not clean, When the claim is released, Then the release is refused and the model gets a follow-up (FSC-12, FSC-13, FSC-14)', () => {
  it('[FSC-01] the report that the self-check prints on stderr gives the reasons of the trace line (valid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      run: { gateRounds: 3 },
      rules: [selfRule({ code: 1, stderr: NOT_CLEAN_TEXT })],
    };
    const { bench } = await finished(seed, '');
    expect(traceOf(bench)).toContain('self-check: not clean: files not committed: 2; a.ts; b.ts');
  });

  it('[FSC-02] a report on both streams keeps the lines of stdout first and the lines of stderr after them (valid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      run: { gateRounds: 3 },
      rules: [
        selfRule({
          code: 1,
          stdout: 'worker-report: not clean (/work/wt)\n  commits not pushed: 4',
          stderr: '  files not committed: 1\n    a.ts',
        }),
      ],
    };
    const { bench } = await finished(seed, '');
    expect(traceOf(bench)).toContain(
      'self-check: not clean: commits not pushed: 4; files not committed: 1; a.ts',
    );
  });

  it('[FSC-03] a self-check that exits 3 and prints nothing ends the run as self-check-failed and the trace names the exit code (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      run: { gateRounds: 3 },
      rules: [selfRule({ code: 3 })],
    };
    const { bench, end } = await finished(seed, '');
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traceOf(bench)).toContain('self-check: could not run: self-check exited 3');
    expect(traceOf(bench)).toContain('cause: self-check-failed');
  });

  it('[FSC-04] a node warning, a stack line and other text around the report never become a reason, and a path counts only below the files line (valid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      run: { gateRounds: 3 },
      rules: [
        selfRule({
          code: 1,
          stdout: 'compiling the report\n    at somewhere (file.js:1:1)',
          stderr: [
            '(node:123) ExperimentalWarning: type stripping is an experimental feature',
            '    at emitWarning (node:internal/process/warning:1:1)',
            'worker-report: not clean (/work/wt)',
            '  git: a rebase is in progress',
            '  commits not pushed: 1',
            '  files not committed: 1',
            '    a.ts',
            '(Use `node --trace-warnings ...` to show where the warning was created)',
          ].join('\n'),
        }),
      ],
    };
    const { bench } = await finished(seed, '');
    expect(traceOf(bench)).toContain(
      'self-check: not clean: git: a rebase is in progress; commits not pushed: 1; files not committed: 1; a.ts',
    );
    expect(traceOf(bench)).not.toContain('ExperimentalWarning');
    expect(traceOf(bench)).not.toContain('somewhere');
  });

  it('[FSC-05] a failed self-check whose output has no line of the report ends the run as self-check-failed and costs the model no round (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      rules: [selfRule({ code: 1, stderr: '(node:1) Warning: something odd' })],
    };
    const { bench, end } = await finished(seed, '');
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[FSC-10] a plan gap that moves the item back to plan releases the claim with a tree that is not clean, keeps the worktree and names the count of files (valid)', async () => {
    const seed = backToPlan({
      rules: [selfRule({ code: 1, stderr: NOT_CLEAN_TEXT })],
      git: { statuses: { [WORKTREE]: ['?? a.ts', '?? b.ts', ' M c.ts'] } },
    });
    const { bench, end } = await finished(seed, GAP_TEXT);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(released(bench)).toBe(1);
    expect(removedWorktree(bench)).toBe(false);
    expect(traceOf(bench)).toContain('self-check: not clean: files not committed: 2; a.ts; b.ts');
    expect(traceOf(bench)).toContain(`worktree kept: ${WORKTREE} (3 files are not committed)`);
  });

  it('[FSC-11] a plan gap with local commits that are not pushed releases the claim and keeps the worktree, although no file is changed (exceptional)', async () => {
    const seed = backToPlan({
      rules: [
        selfRule({
          code: 1,
          stderr: 'worker-report: not clean (/work/wt)\n  commits not pushed: 2',
        }),
      ],
      git: {
        ranges: { [`${WORKTREE} origin/main..HEAD`]: 2 },
        remote: { 'issue-3562': 'c'.repeat(40) },
      },
    });
    const { bench, end } = await finished(seed, GAP_TEXT);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(released(bench)).toBe(1);
    expect(removedWorktree(bench)).toBe(false);
    expect(traceOf(bench)).toContain(`worktree kept: ${WORKTREE} (commits are not pushed)`);
  });

  it('[FSC-12] a hand-off forward with a tree that is not clean is refused: the model gets a follow-up and no claim is released (invalid)', async () => {
    const seed = forward({ rules: [selfRule({ code: 1, stderr: NOT_CLEAN_TEXT })] });
    const { bench, end } = await finished(seed, READY_TEXT);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines[0]).toContain('Do not run `git push`: the runner pushes.');
    expect(released(bench)).toBe(0);
    expect(removedWorktree(bench)).toBe(false);
  });

  it('[FSC-13] a clean hand-off forward releases the claim and removes the worktree as before (valid)', async () => {
    const { bench, end } = await finished(forward(), READY_TEXT);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(released(bench)).toBe(1);
    expect(removedWorktree(bench)).toBe(true);
  });

  it('[FSC-14] a done result that closes the issue with a tree that is not clean is refused (invalid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      rules: [selfRule({ code: 1, stderr: NOT_CLEAN_TEXT })],
    };
    const { bench, end } = await finished(seed, '');
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(released(bench)).toBe(0);
  });

  it('[SCX-01] a self-check that crashes with exit 4 and a stack ends the run as self-check-failed with no follow-up and no round (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      rules: [
        selfRule({ code: 4, stderr: 'TypeError: x is not a function\n    at main (a.ts:1:1)' }),
      ],
    };
    const { bench, end } = await finished(seed, '');
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.cell.get().slots[0]?.run?.gateRounds ?? 0).toBe(0);
    expect(traceOf(bench)).toContain(
      'self-check: could not run: self-check exited 4: TypeError: x is not a function',
    );
  });

  it('[SCX-02] exit 1 with worker-report: not in a git worktree ends the run as self-check-failed (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      rules: [selfRule({ code: 1, stdout: 'worker-report: not in a git worktree (/work/wt)' })],
    };
    const { bench, end } = await finished(seed, '');
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.followUps).toStrictEqual([]);
    expect(traceOf(bench)).toContain('cause: self-check-failed');
  });

  it('[SCX-03] exit 1 with the not clean header and a count still gives the follow-up to commit and push (valid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      rules: [selfRule({ code: 1, stdout: NOT_CLEAN_TEXT })],
    };
    const { bench, end } = await finished(seed, '');
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines[0]).toContain('Do not run `git push`: the runner pushes.');
  });

  it('[SCX-04] exit 1 with only node warnings is no report and ends the run as self-check-failed (invalid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      rules: [selfRule({ code: 1, stderr: '(node:1) ExperimentalWarning: x\n    at y (z:1:1)' })],
    };
    const { bench, end } = await finished(seed, '');
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.followUps).toStrictEqual([]);
  });
});
