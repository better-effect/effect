import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { FAKE_KEPT, FAKE_SHA, FAKE_SNAPSHOT, FAKE_TREE, fakeGit } from '../src/index.ts';

describe('members of the fake git port: unit tests generated from this BDD description: Given the fake git port, When the members are listed, Then the old push with a refspec and the abort of a merge are gone, and the push by sha, the merge check, the commit list and the config findings are present (ZGX-03, ZGX-04), a commit of a tree gives the seeded answer (ZGX-05), a kept commit gives the seeded shas in turn (ZGX-07), and a snapshot commit and the facts of a commit agree unless a seed says other facts (ZGX-06)', () => {
  it('[ZGX-03] the fake git port has no abortMerge and no push with a refspec (invalid)', () => {
    const names = Object.keys(fakeGit({}));
    expect(names.filter((name) => name === 'abortMerge' || name === 'push')).toStrictEqual([]);
  });

  it('[ZGX-04] the fake git port has pushSha, mergeCheck, listCommits and configFindings (valid)', () => {
    const names = Object.keys(fakeGit({}));
    const wanted = ['pushSha', 'mergeCheck', 'listCommits', 'configFindings'];
    expect(wanted.filter((name) => !names.includes(name))).toStrictEqual([]);
  });

  it('[ZGX-05] a commit of a tree is made by default, and a seed can refuse it (valid, invalid)', async () => {
    const ask = { ours: 'origin/main', message: 'm' };
    expect(await run(fakeGit({}).treeCommit(ask))).toMatchObject({ value: { kind: 'made' } });
    const treeCommit = { kind: 'refused', why: 'no commit x' } as const;
    const git = fakeGit({ treeCommit });
    expect(await run(git.treeCommit(ask))).toMatchObject({ value: treeCommit });
    expect(git.calls).toMatchObject([{ method: 'treeCommit' }]);
  });

  it('[ZGX-07] a kept commit gives the default sha, and seeded shas come in turn with the last one repeated (valid)', async () => {
    const ask = { tree: FAKE_SHA, parents: [FAKE_SHA], files: [], message: 'm' };
    expect(await run(fakeGit({}).keptCommit(ask))).toMatchObject({ value: FAKE_KEPT });
    const git = fakeGit({ kept: [FAKE_SHA, FAKE_TREE] });
    for (const value of [FAKE_SHA, FAKE_TREE, FAKE_TREE]) {
      expect(await run(git.keptCommit(ask))).toMatchObject({ value });
    }
  });

  it('[ZGX-06] the facts of a later commit agree with the last snapshot, a seed gives other facts, and a failure is given once (valid, invalid, exceptional)', async () => {
    const git = fakeGit({});
    const made = await run(git.snapshotCommit('/w', 'one'));
    expect(made).toMatchObject({ value: { sha: FAKE_SNAPSHOT, tree: FAKE_TREE, message: 'one' } });
    expect(await run(git.commitFacts('/w', FAKE_SHA))).toMatchObject({
      value: { sha: FAKE_SHA, tree: FAKE_TREE, message: 'one' },
    });
    const facts = { sha: FAKE_SHA, tree: FAKE_SHA, parents: [], message: 'two' };
    const seeded = fakeGit({ snapshot: facts, commitFacts: { [FAKE_SHA]: facts } });
    expect(await run(seeded.snapshotCommit('/w', 'one'))).toMatchObject({ value: facts });
    expect(await run(seeded.commitFacts('/w', FAKE_SHA))).toMatchObject({ value: facts });
    seeded.failNext('snapshotCommit', 'boom');
    expect((await run(seeded.snapshotCommit('/w', 'one'))).kind).toBe('failure');
  });
});
