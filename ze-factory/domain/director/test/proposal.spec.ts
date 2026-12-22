import { describe, it, expect } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';
import { sampleOrder, sampleResult } from '@better-effect/zf-testkit';
import { reviewProblem, patchProblem } from '../src/proposal.ts';
const base = 'b'.repeat(40);
const patch = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-old\n+new\n';
const change = { base, message: 'Update x', patch };
const seed: FinishSeed = {
  state: 'green',
  orderPatch: { workflow: { name: 'Features', expedited: false } },
  git: { head: base },
  effects: [],
  noReleaseReason: true,
  result: { outcome: 'needs-input', change },
  rules: [
    { match: ['git', 'apply'] },
    { match: ['git', 'commit'] },
    { match: ['git', 'rev-list'] },
    { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
    {
      match: ['pnpm', 'preflight'],
      output: {
        stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
          .map((s) => `${s}  1.0s  ok`)
          .join('\n'),
      },
    },
    { match: ['pnpm', 'nx'] },
  ],
};
describe('Director verification of proposed code', () => {
  it('requires evidence and refuses to skip test review for new features', () => {
    const order = sampleOrder({
      state: 'plan-review',
      workflow: { name: 'Features', expedited: false },
    });
    const result = sampleResult({
      effects: [
        { kind: 'swap-state-label', from: 'plan-review', to: 'green', row: 'plan-approve-no-red' },
      ],
    });
    expect(reviewProblem(order, { ...result, verification: 'approved' })).toContain('Test review');
    expect(reviewProblem(order, sampleResult({ effects: [{ kind: 'push' }] }))).toContain(
      'verification',
    );
  });
  it('rejects unsafe paths, metadata and malformed diffs', () => {
    expect(patchProblem(change)).toBeUndefined();
    for (const path of ['../x', '.git/config', '.husky/pre-commit', '.env', 'node_modules/x'])
      expect(patchProblem({ ...change, patch: patch.replaceAll('x.ts', path) })).toBeDefined();
    expect(patchProblem({ ...change, patch: `${patch}old mode 100644\n` })).toBeDefined();
  });
  it('refuses to accept a modified work order', async () => {
    const b = finishBench({ ...seed, run: { orderDigest: 'wrong' } });
    await prepareFiles(b, seed);
    expect(await runFinish(b)).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(b.exec.calls.some((c) => c.args[0] === 'apply')).toBe(false);
    expect(b.followUps).toHaveLength(0);
  });
  it('returns stale proposals without applying them', async () => {
    const b = finishBench(seed);
    await prepareFiles(b, {
      ...seed,
      resultText: JSON.stringify({
        ...b.input.result,
        change: { ...change, base: 'a'.repeat(40) },
      }),
    });
    await runFinish(b);
    expect(b.followUps[0]?.lines.join(' ')).toContain('Stale patch');
    expect(b.exec.calls.some((c) => c.args[0] === 'apply')).toBe(false);
  });
  it('keeps a failed revision local and returns the new base for a correction', async () => {
    const b = finishBench({
      ...seed,
      rules: [
        {
          match: ['node', 'clean-room'],
          output: { code: 2, stderr: 'clean-room: 3 shared lines' },
        },
        ...(seed.rules ?? []),
      ],
    });
    await prepareFiles(b, { ...seed, resultText: JSON.stringify({ ...b.input.result, change }) });
    const after = 'd'.repeat(40);
    const deps = {
      ...b.deps,
      git: {
        ...b.deps.git,
        head: () => async () =>
          Promise.resolve(ok(b.exec.calls.some((c) => c.args[0] === 'commit') ? after : base)),
        countCommits: (cwd: string, range: string) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : b.deps.git.countCommits(cwd, range),
      },
    };
    expect(await runFinish({ ...b, deps })).toMatchObject({ kind: 'follow-up' });
    expect(b.followUps[0]?.lines.join(' ')).toContain(after);
    expect(b.cell.get().slots[0]?.run?.proposal).toMatchObject({ verified: false, head: after });
    expect(b.git.shaPushes).toHaveLength(0);
  });
  it('applies the text through stdin and reports the verified revision before any push', async () => {
    const b = finishBench(seed);
    await prepareFiles(b, { ...seed, resultText: JSON.stringify({ ...b.input.result, change }) });
    const after = 'c'.repeat(40);
    const deps = {
      ...b.deps,
      git: {
        ...b.deps.git,
        head: () => async () =>
          Promise.resolve(ok(b.exec.calls.some((c) => c.args[0] === 'commit') ? after : base)),
        countCommits: (cwd: string, range: string) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : b.deps.git.countCommits(cwd, range),
      },
    };
    const end = await runFinish({ ...b, deps });
    expect(b.exec.calls.find((c) => c.args[0] === 'apply')?.stdin).toBe(patch);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(b.followUps[0]?.lines.join(' ')).toContain(after);
    expect(b.cell.get().slots[0]?.run?.proposal).toMatchObject({ verified: true, head: after });
    expect(b.git.shaPushes).toHaveLength(0);
  });
});
