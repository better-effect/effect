import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE, SAMPLE_SHA } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const MAIN = 'm'.repeat(40);
const BASE = 'b'.repeat(40);
const COMMITTED = 'c'.repeat(40);
const CHANGE = { base: BASE, message: 'Edit the parser' };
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
const WORKFLOW = { workflow: { name: 'Features', expedited: false } } as const;

const HANDOFF: FinishSeed = {
  state: 'green',
  orderPatch: WORKFLOW,
  effects: GREEN_HANDOFF,
  result: { outcome: 'handed-off', releaseReason: 'handoff' },
  run: { proposal: { base: BASE, head: SAMPLE_SHA, digest: 'd', verified: true } },
  rules: RULES,
  git: {
    head: SAMPLE_SHA,
    remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
    ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
  },
};
const CHANGED: FinishSeed = {
  state: 'green',
  orderPatch: WORKFLOW,
  effects: [],
  noReleaseReason: true,
  result: { outcome: 'needs-input' },
  rules: RULES,
  git: { head: BASE, status: [' M src/a.ts'] },
};

async function started(seed: FinishSeed, patch: object): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(
    bench,
    { ...seed, resultText: JSON.stringify({ ...bench.input.result, ...patch }) },
    GREEN_READY_BODIES,
  );
  bench.flags.stopping = true;
  return bench;
}

function committing(bench: FinishBench): FinishBench {
  const moved = (): boolean => bench.git.calls.some((call) => call.method === 'commitStaged');
  const { git } = bench.deps;
  return {
    ...bench,
    deps: {
      ...bench.deps,
      git: {
        ...git,
        status: (cwd: string) => (moved() ? async () => Promise.resolve(ok([])) : git.status(cwd)),
        head: () => async () => Promise.resolve(ok(moved() ? COMMITTED : BASE)),
        countCommits: (cwd: string, range: string) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : git.countCommits(cwd, range),
      },
    },
  };
}

function traceOf(bench: FinishBench): string {
  return (
    bench.tracker
      .commentsOf(SAMPLE_ISSUE)
      .map((comment) => comment.body)
      .find((body) => body.startsWith('TRACE')) ?? ''
  );
}

function committed(bench: FinishBench): boolean {
  return bench.git.calls.some((call) => call.method === 'commitStaged');
}

describe('finish under a drain: unit tests generated from this BDD description: Given a coding run that works while the runner drains, When its result holds a change, Then the change is committed, the gates run and the model is asked for the hand-off (FDR-01); When its result hands off a commit whose checks passed, Then the commit is pushed and the item moves (FDR-02); When the drain became a stop now, Then the same hand-off ends as stopped with no push (FDR-03); When git fails under a drain, Then the run ends with the cause of git and not with the cause of a person (FDR-04)', () => {
  it('[FDR-01] a change under a drain is committed and gated, and the model is asked for the hand-off (valid)', async () => {
    const bench = committing(await started(CHANGED, { change: CHANGE }));
    const end = await runFinish(bench, { stopping: 'drain' });
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(committed(bench)).toBe(true);
    expect(bench.cell.get().slots[0]?.run?.proposal).toMatchObject({
      head: COMMITTED,
      verified: true,
    });
    expect(bench.followUps[0]?.lines.join(' ')).toContain('the required checks passed');
    expect(traceOf(bench)).toBe('');
  });

  it('[FDR-02] a hand-off of a verified commit under a drain is pushed and moves the item (valid)', async () => {
    const bench = await started(HANDOFF, { verification: 'checked' });
    const end = await runFinish(bench, { stopping: 'drain' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.git.shaPushes).toStrictEqual([{ sha: SAMPLE_SHA, branch: 'issue-3562' }]);
    expect(traceOf(bench)).toContain('outcome=handed-off');
  });

  it('[FDR-03] the same hand-off at a stop now ends as stopped by a person with no push (invalid)', async () => {
    const bench = await started(HANDOFF, { verification: 'checked' });
    bench.flags.stopped = true;
    const end = await runFinish(bench, { stopping: 'now' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(bench.git.shaPushes).toStrictEqual([]);
    expect(traceOf(bench)).toContain('cause: stopped-by-a-person');
  });

  it('[FDR-04] a commit that git refuses under a drain ends with the cause of git (exceptional)', async () => {
    const bench = await started(CHANGED, { change: CHANGE });
    bench.git.failNext('commitStaged', 'git commit failed', 'the index is locked');
    expect(await runFinish(bench, { stopping: 'drain' })).toMatchObject({ kind: 'finished' });
    expect(traceOf(bench)).toContain('cause: director-commit-failed');
    expect(traceOf(bench)).not.toContain('stopped-by-a-person');
  });
});
