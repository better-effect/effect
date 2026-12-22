import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';

const NETWORK = { kind: 'repository', repository: 'octo/repo' } as const;

function recording(): { readonly exec: Exec; readonly calls: ExecInput[] } {
  const calls: ExecInput[] = [];
  const exec: Exec = (input) => {
    calls.push(input);
    return async () => Promise.resolve(ok({ code: 0, stdout: 'abc\n', stderr: '' }));
  };
  return { exec, calls };
}

function messageOf(result: Result<unknown, GitError>): string {
  return result.kind === 'failure' ? result.error.message : result.kind;
}

describe('git adapter members that are not built yet: unit tests generated from this BDD description: Given a git port over a recording exec, When pushSha, mergeCheck, listCommits or configFindings is called, Then each fails with a GitError whose message is not-built and the member name and no process runs, and a port that has a network and an environment answers the present members with the same calls as before', () => {
  it('[ZGNB-01] pushSha, mergeCheck, listCommits and configFindings of the git adapter fail with not-built and run no git (exceptional)', async () => {
    const { exec, calls } = recording();
    const git = gitPort({ mainClone: '/main', exec });
    const sha = 'a'.repeat(40);
    const results = [
      await run(git.pushSha({ sha, branch: 'issue-7' })),
      await run(git.mergeCheck('HEAD', 'origin/issue-7')),
      await run(git.listCommits('/main', { include: 'origin/x', exclude: [], noMerges: true })),
      await run(git.configFindings('/w/a')),
    ];
    expect(results.map(messageOf)).toStrictEqual([
      'not-built: pushSha',
      'not-built: mergeCheck',
      'not-built: listCommits',
      'not-built: configFindings',
    ]);
    for (const result of results) {
      expect(result.kind === 'failure' ? result.error : undefined).toBeInstanceOf(GitError);
    }
    expect(calls).toStrictEqual([]);
  });

  it('[ZGNB-02] a git port with a network and an env answers the present members with the same words as before and passes the kept variables (valid)', async () => {
    const plain = recording();
    const full = recording();
    const before = gitPort({ mainClone: '/main', exec: plain.exec });
    const after = gitPort({
      mainClone: '/main',
      exec: full.exec,
      network: NETWORK,
      env: { PATH: '/bin' },
    });
    expect(await run(before.revParse('HEAD'))).toStrictEqual(await run(after.revParse('HEAD')));
    expect(await run(before.head('/main'))).toStrictEqual(await run(after.head('/main')));
    const words = (calls: readonly ExecInput[]): unknown[] =>
      calls.map((call) => [call.command, call.args, call.cwd]);
    expect(words(full.calls)).toStrictEqual(words(plain.calls));
    expect(full.calls[0]?.env?.['PATH']).toBe('/bin');
    expect(full.calls.length).toBeGreaterThan(0);
  });
});
