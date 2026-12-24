import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { GitError, serialLock } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { fakeGit } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import { makeWorktree, readWorktreeFacts } from '../src/worktree.ts';
import { worktreePlan } from '../src/worktree-plan.ts';
import type { PullHead, WorktreePlan } from '../src/worktree-plan.ts';

const ROOT = '/main/.worktrees';
const RUN = 'octo/mbp/mbp-worker-1@20261218T100000Z';
const SHA = 'a'.repeat(40);

function seedOf(name: string, branch: string | undefined, over: Partial<GitSeed> = {}): GitSeed {
  const path = `${ROOT}/${name}`;
  return { worktrees: [{ path, head: SHA, branch }], marks: { [path]: RUN }, head: SHA, ...over };
}

async function planned(
  git: GitPort,
  state: WorkState = 'red',
  pull?: PullHead,
): Promise<WorktreePlan> {
  const facts = await run(
    readWorktreeFacts(git, memoryFolder(), {
      mainClone: '/main',
      root: ROOT,
      state,
      issue: 12,
      branch: 'issue-12',
      pull,
      continues: undefined,
      runId: RUN,
    }),
  );
  return worktreePlan(valueOf(facts));
}

describe('worktree of the same run: unit tests generated from this BDD description: Given a run whose worktree was made before a restart, When its prepare runs again, Then the clean worktree with the mark of the run is used again and no second one is made (RSM-42); When the worktree belongs to another run, is busy, is dirty, stands on another branch or shows another pull head, Then a new worktree is planned (RSM-43); When git cannot read the marks, Then the plan is the plan of a first prepare (RSM-44)', () => {
  it('[RSM-42] a worktree with the mark of this run is reused, also a review worktree at the pull head, and nothing is added (valid)', async () => {
    const git = fakeGit(seedOf('red-12', 'issue-12'));
    const plan = await planned(git);
    expect(plan).toMatchObject({ kind: 'reuse', path: `${ROOT}/red-12`, branch: 'issue-12' });
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan,
          runId: RUN,
          instance: 'inst-a',
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made).toMatchObject({ kind: 'made', baseSha: SHA });
    expect(git.calls.map((call) => call.method)).not.toContain('addWorktree');
    const review = fakeGit(seedOf('code-review-12', undefined));
    expect(await planned(review, 'code-review', { number: 41, headSha: SHA })).toMatchObject({
      kind: 'reuse',
      name: 'code-review-12',
      branch: null,
    });
  });

  it('[RSM-43] a foreign mark, a process inside, changed files, another branch and another pull head give a new worktree (invalid)', async () => {
    const path = `${ROOT}/red-12`;
    const seeds: readonly GitSeed[] = [
      seedOf('red-12', 'issue-12', { marks: { [path]: 'octo/mbp/w9@20261218T100000Z' } }),
      seedOf('red-12', 'issue-12', { processes: { [path]: [{ pid: 9, command: 'node' }] } }),
      seedOf('red-12', 'issue-12', { statuses: { [path]: [' M a.ts'] } }),
      seedOf('red-12', 'issue-99'),
    ];
    for (const seed of seeds) {
      expect(await planned(fakeGit(seed))).toMatchObject({ kind: 'add', name: 'red-12-2' });
    }
    const moved = await planned(fakeGit(seedOf('code-review-12', undefined)), 'code-review', {
      number: 41,
      headSha: 'd'.repeat(40),
    });
    expect(moved).toMatchObject({ kind: 'add', name: 'code-review-12-2' });
  });

  it('[RSM-44] marks that cannot be read give the plan of a first prepare (exceptional)', async () => {
    const git: GitPort = {
      ...fakeGit(seedOf('red-12', 'issue-12')),
      readWorktreeMark: () =>
        op<{ errors: GitError }>('no-mark')(async (ctx) =>
          Promise.resolve(ctx.fail(new GitError({ message: 'locked', args: [], stderr: '' }))),
        ),
    };
    expect(await planned(git)).toMatchObject({ kind: 'add', name: 'red-12-2' });
  });
});
