import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SELF = ['node', '--conditions=@better-effect/source'];
const BASE = 'c'.repeat(40);
const HEAD = 'd'.repeat(40);
const PATCH = 'diff --git a/src/x.ts b/src/x.ts\n+one\n';
const UNPUSHED_RULE: ExecRule = {
  match: SELF,
  output: { code: 1, stdout: 'worker-report: not clean (/work/wt)\n  commits not pushed: 1' },
};
const DIRTY_RULE: ExecRule = {
  match: SELF,
  output: {
    code: 1,
    stdout: 'worker-report: not clean (/work/wt)\n  files not committed: 1\n    a.ts',
  },
};
const BODIES = { 'bodies/dispute.md': 'DISPUTE round=1 worker=octo/mbp/w-1 model=m head=local' };
const dispute: readonly ResultEffect[] = [
  { kind: 'comment', on: 'issue', marker: 'dispute', bodyFile: 'bodies/dispute.md' },
  { kind: 'swap-state-label', from: 'green', to: 'red', row: 'green-dispute' },
];

function seedOf(rule: ExecRule, patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'green',
    effects: dispute,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [rule],
    git: {
      remote: { 'issue-3562': BASE },
      heads: { [WORKTREE]: HEAD },
      ranges: { [`${WORKTREE} origin/main..HEAD`]: 1 },
      diff: PATCH,
      statuses: { [WORKTREE]: [] },
    },
    ...patch,
  };
}

async function finished(seed: FinishSeed) {
  const bench: FinishBench = finishBench(seed);
  await prepareFiles(bench, seed, BODIES);
  const end = await runFinish(bench);
  return { bench, end };
}

function traceOf(bench: FinishBench): string {
  return (
    bench.tracker.commentsOf(SAMPLE_ISSUE).find((comment) => comment.body.startsWith('TRACE'))
      ?.body ?? ''
  );
}

function patchesOf(bench: FinishBench): readonly string[] {
  return Object.keys(bench.files.runFiles()).filter((name) => name.endsWith('.patch'));
}

function removed(bench: FinishBench): boolean {
  return bench.git.calls.some((call) => call.method === 'removeWorktree');
}

describe('green dispute with commits that are not pushed: unit tests generated from this BDD description. Given a green result that swaps by the row green-dispute with no push effect, When the worktree holds commits that are not pushed or files that are not committed, Then the runner releases the item to red with no follow-up, keeps the worktree, saves the commits that are not pushed as the patch dispute-<head>.patch in the run folder and names it in the trace (DSPP-01); When the commits are already on the remote or the diff is empty, Then no patch is written (DSPP-02); When the diff cannot be read or the head cannot be read, Then the release goes on and the trace names no patch (DSPP-03); When the result carries a push, Then the normal rule holds: files that are not committed get a follow-up (DSPP-04); When the result is no dispute, Then no patch is written (DSPP-05)', () => {
  it('[DSPP-01] a dispute with commits that are not pushed is released, the commits are saved as a patch in the run folder and the trace names it (valid)', async () => {
    const { bench, end } = await finished(seedOf(UNPUSHED_RULE));
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('stage:red');
    const file = `${SAMPLE_RUN_DIR}/dispute-${HEAD.slice(0, 12)}.patch`;
    expect(bench.files.runFiles()[file]).toBe(PATCH);
    expect(traceOf(bench)).toContain(`dispute patch: ${file} (base ${BASE}, head ${HEAD})`);
    expect(removed(bench)).toBe(false);
    expect(bench.git.shaPushes).toHaveLength(0);
  });

  it('[DSPP-02] an empty diff or a head that equals the base writes no patch, and the dispute is still released (valid)', async () => {
    const empty = await finished(
      seedOf(DIRTY_RULE, {
        git: { remote: { 'issue-3562': BASE }, heads: { [WORKTREE]: HEAD }, diff: '' },
      }),
    );
    expect(empty.end).toMatchObject({ kind: 'finished' });
    expect(patchesOf(empty.bench)).toStrictEqual([]);
    const same = await finished(
      seedOf(DIRTY_RULE, {
        git: { remote: { 'issue-3562': HEAD }, heads: { [WORKTREE]: HEAD }, diff: PATCH },
      }),
    );
    expect(same.end).toMatchObject({ kind: 'finished' });
    expect(patchesOf(same.bench)).toStrictEqual([]);
  });

  it('[DSPP-03] a diff that cannot be read writes no patch and does not stop the release (exceptional)', async () => {
    const seed = seedOf(UNPUSHED_RULE);
    const bench: FinishBench = finishBench(seed);
    await prepareFiles(bench, seed, BODIES);
    bench.git.failNext('diff', 'fatal: bad revision');
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(traceOf(bench)).not.toContain('dispute patch');
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('stage:red');
  });

  it('[DSPP-04] a dispute that carries a push keeps the normal rule: files that are not committed get a follow-up and nothing is written (invalid)', async () => {
    const seed = seedOf(DIRTY_RULE, { effects: [{ kind: 'push' }, ...dispute] });
    const { bench, end } = await finished(seed);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines).toStrictEqual([
      'The worktree is not clean: commit your work, and keep the effect `push` in the result. Do not run `git push`: the runner pushes. Then write the result again.',
    ]);
    expect(patchesOf(bench)).toStrictEqual([]);
  });

  it('[DSPP-05] a hand-off that is no dispute writes no patch (valid)', async () => {
    const seed = seedOf(UNPUSHED_RULE, {
      state: 'red',
      effects: [{ kind: 'swap-state-label', from: 'red', to: 'plan', row: 'red-to-plan' }],
    });
    const { bench, end } = await finished(seed);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(patchesOf(bench)).toStrictEqual([]);
  });
});
