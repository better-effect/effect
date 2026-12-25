import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { FROZEN_DIFF_FILE, frozenDiffInput, patchOfPaths } from '../src/frozen-diff.ts';
import type { FrozenAsk } from '../src/frozen-diff.ts';

const MAIN = '/main';
const FROZEN = '09eb2bc33b5e1a6cfc3af3448dffc9dca4fe12e9';
const HEAD = 'e1df067cf3b3c5c2574c002d5a082618023fbb59';
const OWN_COMMIT = '1'.repeat(40);
const OWN = `${MAIN}|${HEAD}|${FROZEN},origin/main|true`;
const ALL = `${MAIN}|${HEAD}|${FROZEN},origin/main|false`;
const SPEC = 'packages/a/test/x.spec.ts';
const SOURCE = 'packages/a/src/x.ts';
const SPEC_PART = `diff --git a/${SPEC} b/${SPEC}\nindex 1..2 100644\n--- a/${SPEC}\n+++ b/${SPEC}\n@@ -1 +1 @@\n-old\n+new\n`;
const SOURCE_PART = `diff --git a/${SOURCE} b/${SOURCE}\nindex 3..4 100644\n--- a/${SOURCE}\n+++ b/${SOURCE}\n@@ -1 +1 @@\n-a\n+b\n`;
const FROZEN_ASK: FrozenAsk = { kind: 'frozen', sha: FROZEN, verdictUrl: 'https://x.test/v' };

function gitOf(seed: GitSeed = {}): FakeGit {
  return fakeGit({
    remote: { [FROZEN]: FROZEN, 'origin/issue-12': HEAD },
    commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] },
    changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: [SPEC, SOURCE] },
    diff: `${SOURCE_PART}${SPEC_PART}`,
    ...seed,
  });
}

async function textOf(git: FakeGit, frozen: FrozenAsk = FROZEN_ASK): Promise<string> {
  const file = valueOf(
    await run(frozenDiffInput({ git, mainClone: MAIN }, { branch: 'issue-12', frozen })),
  );
  expect(file.name).toBe(FROZEN_DIFF_FILE);
  return file.text;
}

const diffCalls = (git: FakeGit): readonly unknown[] =>
  git.calls.filter((call) => call.method === 'diff').map((call) => call.args);

describe('frozen diff input: unit tests generated from this BDD description: Given a code review order with the frozen RED commit of the markers, the issue branch and a local clone, When the director writes the input frozen-diff.md before the order, Then the file names the frozen commit and the head of the branch, lists each frozen path that a commit of the branch changed after the frozen commit with its short shas, holds the patch of only those paths read from the local git with the range as argument words, says none when no frozen path changed, and says why the check cannot run when no commit is frozen, the frozen sha is no sha, the frozen commit or the remote branch is not in the local clone, or the git read fails, with no GitHub call', () => {
  it('[ADFD-01] a spec changed by an own commit is listed with its short sha and only its patch is kept (valid)', async () => {
    const git = gitOf();
    const text = await textOf(git);
    expect(text).toContain(`Frozen commit: \`${FROZEN}\``);
    expect(text).toContain(`Head: \`${HEAD}\`, the head of \`origin/issue-12\``);
    expect(text).toContain(`- \`${SPEC}\` (1111111)`);
    expect(text).toContain(SPEC_PART);
    expect(text).not.toContain(SOURCE_PART);
    expect(diffCalls(git)).toStrictEqual([[MAIN, `${FROZEN}..${HEAD}`, false]]);
  });

  it('[ADFD-02] no frozen path changed: the list says none and no patch is read (valid)', async () => {
    const git = gitOf({ changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: [SOURCE] } });
    const text = await textOf(git);
    expect(text).toContain(
      '## Frozen paths that commits of the branch changed after the frozen commit\n\n- none\n',
    );
    expect(diffCalls(git)).toStrictEqual([]);
  });

  it('[ADFD-03] no frozen commit, or a commit with no approving red review verdict, says so and reads no git (invalid)', async () => {
    const none = gitOf();
    expect(await textOf(none, { kind: 'none' })).toContain(
      'No frozen commit: no `RED READY` marker',
    );
    const unapproved = gitOf();
    expect(await textOf(unapproved, { kind: 'no-authority', sha: FROZEN })).toContain(
      `no approving verdict of red review names \`${FROZEN}\``,
    );
    expect(none.calls).toStrictEqual([]);
    expect(unapproved.calls).toStrictEqual([]);
  });

  it('[ADFD-04] a frozen sha that is no hex sha of 7 to 40 characters is refused before any git call (invalid)', async () => {
    for (const bad of ['--output=/tmp/x', 'abc12', 'HEAD', `${FROZEN}0`, 'g'.repeat(40)]) {
      const git = gitOf();
      expect(await textOf(git, { kind: 'frozen', sha: bad, verdictUrl: 'u' })).toContain(
        'is no commit sha',
      );
      expect(git.calls).toStrictEqual([]);
    }
  });

  it('[ADFD-05] a frozen commit that is not in the local clone, and a branch with no remote ref, say so (exceptional)', async () => {
    const missing = await textOf(gitOf({ remote: { 'origin/issue-12': HEAD } }));
    expect(missing).toContain(`The frozen commit \`${FROZEN}\` is not in the local clone`);
    const noBranch = await textOf(gitOf({ remote: { [FROZEN]: FROZEN } }));
    expect(noBranch).toContain('`origin/issue-12` is not in the local clone');
  });

  it('[ADFD-06] a git read that fails says the frozen paths cannot be read, with the reason (exceptional)', async () => {
    const git = gitOf();
    git.failNext('listCommits', 'fatal: bad revision');
    expect(await textOf(git)).toContain('The frozen paths cannot be read: ');
    const patch = gitOf();
    patch.failNext('diff', 'fatal: bad object');
    expect(await textOf(patch)).toContain('The patch cannot be read: ');
  });

  it('[ADFD-07] the patch keeps only the sections of the named paths, a rename by its new path too (valid)', () => {
    const rename = `diff --git a/old/x.spec.ts b/${SPEC}\nsimilarity index 90%\n`;
    expect(patchOfPaths(`${SOURCE_PART}${rename}`, [SPEC])).toBe(rename);
    expect(patchOfPaths(SOURCE_PART, [SPEC])).toBe('');
  });
});
