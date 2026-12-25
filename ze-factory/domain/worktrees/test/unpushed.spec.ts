import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { unpushedCount } from '../src/unpushed.ts';

const PATH = '/main/.worktrees/scratch/run/red-7';
const SHA = 'a'.repeat(40);
const TRACKING = 'refs/remotes/origin/issue-7';

describe('unpushed commits: unit tests generated from this BDD description: Given a worktree, its branch and a fake git, When unpushedCount counts the commits that the remote branch does not hold, Then a worktree at the old head of a remote branch that moved ahead counts 0, a worktree with one commit of its own counts 1, a branch with no remote branch counts against origin/main, and a count that fails gives the detail of the failure (UNP-01 to UNP-03)', () => {
  it('[UNP-01] a clean scratch at the old remote head after the remote moved ahead counts 0 (valid)', async () => {
    const git = fakeGit({
      remote: { [TRACKING]: SHA },
      ranges: { [`${PATH} origin/issue-7..HEAD`]: 0, [`${PATH} origin/main..HEAD`]: 3 },
    });
    expect(valueOf(await run(unpushedCount(git, { path: PATH, branch: 'issue-7' })))).toStrictEqual(
      { ok: true, count: 0 },
    );
    expect(git.calls.map((call) => [call.method, ...call.args])).toStrictEqual([
      ['revParse', TRACKING, PATH],
      ['countCommits', PATH, 'origin/issue-7..HEAD'],
    ]);
  });

  it('[UNP-02] one local commit that the remote branch does not hold counts 1, and with no remote branch the count is against origin/main (invalid)', async () => {
    const pushed = fakeGit({
      remote: { [TRACKING]: SHA },
      ranges: { [`${PATH} origin/issue-7..HEAD`]: 1 },
    });
    expect(
      valueOf(await run(unpushedCount(pushed, { path: PATH, branch: 'issue-7' }))),
    ).toStrictEqual({ ok: true, count: 1 });
    const local = fakeGit({ ranges: { [`${PATH} origin/main..HEAD`]: 2 } });
    expect(
      valueOf(await run(unpushedCount(local, { path: PATH, branch: 'issue-7' }))),
    ).toStrictEqual({ ok: true, count: 2 });
  });

  it('[UNP-03] a count that fails, and a ref read that fails, give the detail and no number (exceptional)', async () => {
    const counting = fakeGit({ remote: { [TRACKING]: SHA } });
    counting.failNext('countCommits', 'fatal: bad revision');
    const counted = valueOf(await run(unpushedCount(counting, { path: PATH, branch: 'issue-7' })));
    expect(counted.ok ? counted : counted.detail).toContain('fatal: bad revision');
    const reading = fakeGit();
    reading.failNext('revParse', 'fatal: broken');
    const read = valueOf(await run(unpushedCount(reading, { path: PATH, branch: 'issue-7' })));
    expect(read.ok ? read : read.detail).toContain('fatal: broken');
  });
});
