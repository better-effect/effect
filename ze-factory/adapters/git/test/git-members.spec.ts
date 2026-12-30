import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Exec } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';

const REMOVED = ['abortMerge', 'push'];
const NO_EXEC: Exec = () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' }));

describe('members of the real git port: unit tests generated from this BDD description: Given the real git port over an exec that runs nothing, When the members are listed, Then the old push with a refspec and the abort of a merge are gone, and the push by sha, the merge check, the commit list and the config findings are present (ZGX-01, ZGX-02)', () => {
  it('[ZGX-01] the real git port has no abortMerge and no push with a refspec (invalid)', () => {
    const port = gitPort({ mainClone: '/clone', exec: NO_EXEC });
    expect(Object.keys(port).filter((name) => REMOVED.includes(name))).toStrictEqual([]);
  });

  it('[ZGX-02] the real git port has pushSha, mergeCheck, listCommits and configFindings (valid)', () => {
    const names = Object.keys(gitPort({ mainClone: '/clone', exec: NO_EXEC }));
    const wanted = ['pushSha', 'mergeCheck', 'listCommits', 'configFindings'];
    expect(wanted.filter((name) => !names.includes(name))).toStrictEqual([]);
  });
});
