import { describe, expect, it } from '@rstest/core';
import { fakeGit } from '../src/index.ts';

describe('members of the fake git port: unit tests generated from this BDD description: Given the fake git port, When the members are listed, Then the old push with a refspec and the abort of a merge are gone, and the push by sha, the merge check, the commit list and the config findings are present (ZGX-03, ZGX-04)', () => {
  it('[ZGX-03] the fake git port has no abortMerge and no push with a refspec (invalid)', () => {
    const names = Object.keys(fakeGit({}));
    expect(names.filter((name) => name === 'abortMerge' || name === 'push')).toStrictEqual([]);
  });

  it('[ZGX-04] the fake git port has pushSha, mergeCheck, listCommits and configFindings (valid)', () => {
    const names = Object.keys(fakeGit({}));
    const wanted = ['pushSha', 'mergeCheck', 'listCommits', 'configFindings'];
    expect(wanted.filter((name) => !names.includes(name))).toStrictEqual([]);
  });
});
