import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { githubPullRequests } from '../src/github-pull-requests.ts';
import type { GhRun } from '../src/index.ts';

const CHECKED = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const RUN_LIST = `run list -R octo/repo --workflow ci.yml --commit ${CHECKED} --limit 1 --json databaseId --jq .[0].databaseId`;

async function rerunAt(head: string) {
  const seen: string[] = [];
  const run: GhRun = (args) => {
    seen.push(args.join(' '));
    return async () => Promise.resolve(ok(args[0] === 'api' ? head : '51'));
  };
  const port = githubPullRequests({ run, repository: 'octo/repo', trust: NO_TRUSTED_LOGINS });
  return { result: await port.rerunVerdict(9, CHECKED)({}), seen };
}

describe('rerunning the GitHub Verdict job', () => {
  it('[ADTG-4103-1] [regression] a head that did not move re-runs the failed jobs of the CI run of that commit (valid)', async () => {
    const { result, seen } = await rerunAt(CHECKED);
    expect(result.kind).toBe('ok');
    expect(seen).toStrictEqual([
      'api repos/octo/repo/pulls/9 --jq .head.sha',
      RUN_LIST,
      'run rerun 51 -R octo/repo --failed',
    ]);
  });

  it('[ADTG-120] [regression] a head that moved after the check is stale, and no run is looked up or re-run (exceptional)', async () => {
    const { result, seen } = await rerunAt(MOVED);
    expect(result).toMatchObject({
      kind: 'failure',
      error: {
        class: 'stale',
        message: `the head of PR #9 is ${MOVED}, not the checked ${CHECKED}: nothing was re-run`,
      },
    });
    expect(seen).toStrictEqual(['api repos/octo/repo/pulls/9 --jq .head.sha']);
  });
});
