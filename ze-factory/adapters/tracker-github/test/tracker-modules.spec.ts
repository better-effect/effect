import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { TRACKER_CONCERNS, TRACKER_METHODS } from '@better-effect/zf-ports';
import type { PullRequestPort, TrackerPort } from '@better-effect/zf-ports';
import {
  githubClaimRefs,
  githubIssues,
  githubMergeQueue,
  githubPullRequests,
  trackerPort,
} from '../src/index.ts';
import type { GhRun } from '../src/index.ts';

const REPOSITORY = 'octo/repo';
const API = `repos/${REPOSITORY}`;

interface Seen {
  readonly args: readonly string[];
  readonly write: boolean;
}

function scripted(answers: readonly (readonly [string, string])[]): {
  readonly run: GhRun;
  readonly seen: Seen[];
} {
  const seen: Seen[] = [];
  const run: GhRun = (args, options) => {
    seen.push({ args, write: options.write });
    const line = args.join(' ');
    const found = answers.find(([key]) => line.includes(key));
    return async () => Promise.resolve(ok(found === undefined ? '' : found[1]));
  };
  return { run, seen };
}

function broken(): GhRun {
  return () => async () =>
    Promise.resolve(
      err(
        new TrackerError({
          message: 'gh: HTTP 502',
          class: 'outage',
          status: 502,
          write: false,
        }),
      ),
    );
}

async function settled<A>(operation: Op<A, TrackerError>): Promise<string> {
  const result = await operation({});
  if (result.kind === 'ok') return `ok:${JSON.stringify(result.value)}`;
  return result.kind === 'failure' ? `failure:${result.error.class}` : result.kind;
}

const context = (run: GhRun) => ({ run, repository: REPOSITORY });

describe('github tracker modules: unit tests generated from this BDD description: Given the four github modules and the factory that composes them, When each module is built with a scripted gh runner, Then it holds only the methods of its concern, sends the gh arguments of its methods, and a second host can replace one module', () => {
  it('[ADTG-01] the composed trackerPort holds exactly the methods of TrackerPort (valid)', () => {
    const port = trackerPort({
      repository: REPOSITORY,
      command: ['gh'],
      git: ['git'],
      mainClone: '/main',
      bodyFolder: '/bodies',
      exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
    });
    expect(Object.keys(port).toSorted()).toStrictEqual(Object.keys(TRACKER_METHODS).toSorted());
  });

  it('[ADTG-02] each module holds exactly the methods of its own concern (valid)', () => {
    const { run } = scripted([]);
    const base = context(run);
    expect(Object.keys(githubIssues(base)).toSorted()).toStrictEqual(
      [...TRACKER_CONCERNS.issues].toSorted(),
    );
    expect(
      Object.keys(githubClaimRefs({ ...base, git: run, mainClone: '/main' })).toSorted(),
    ).toStrictEqual([...TRACKER_CONCERNS.claimRefs].toSorted());
    expect(Object.keys(githubPullRequests(base)).toSorted()).toStrictEqual(
      [...TRACKER_CONCERNS.pullRequests].toSorted(),
    );
    expect(Object.keys(githubMergeQueue(base)).toSorted()).toStrictEqual(
      [...TRACKER_CONCERNS.mergeQueue].toSorted(),
    );
  });

  it('[ADTG-03] the merge queue module alone reads the head and then merges with --auto (valid)', async () => {
    const { run, seen } = scripted([[`${API}/pulls/9`, `${'a'.repeat(40)}\n`]]);
    expect(await settled(githubMergeQueue(context(run)).queuePull(9))).toBe('ok:undefined');
    expect(seen).toStrictEqual([
      { args: ['api', `${API}/pulls/9`, '--jq', '.head.sha'], write: false },
      {
        args: [
          'pr',
          'merge',
          '9',
          '-R',
          REPOSITORY,
          '--auto',
          '--match-head-commit',
          'a'.repeat(40),
        ],
        write: true,
      },
    ]);
  });

  it('[ADTG-04] the claim refs module lists the claims with git in the main clone, not with gh (valid)', async () => {
    const gh = scripted([]);
    const git = scripted([['ls-remote', `abc\trefs/heads/claim/plan-1\n`]]);
    const port = githubClaimRefs({ ...context(gh.run), git: git.run, mainClone: '/main' });
    expect(await settled(port.claimRefs())).toBe('ok:["refs/heads/claim/plan-1"]');
    expect(gh.seen).toStrictEqual([]);
    expect(git.seen).toStrictEqual([
      { args: ['-C', '/main', 'ls-remote', 'origin', 'refs/heads/claim/*'], write: false },
    ]);
  });

  it('[ADTG-05] the issue module reads an issue number as an issue row and refuses an unreadable row (invalid)', async () => {
    const bad = scripted([[`${API}/issues/5`, 'not json']]);
    expect(await settled(githubIssues(context(bad.run)).issue(5))).toBe('failure:unrecognized');
    const empty = scripted([['user', '  \n']]);
    expect(await settled(githubIssues(context(empty.run)).login())).toBe('failure:unrecognized');
  });

  it('[ADTG-06] a failed gh call reaches the caller as the same TrackerError in every module (exceptional)', async () => {
    const run = broken();
    expect(await settled(githubIssues(context(run)).issue(5))).toBe('failure:outage');
    expect(await settled(githubPullRequests(context(run)).pull(5))).toBe('failure:outage');
    expect(await settled(githubMergeQueue(context(run)).queueState(5))).toBe('failure:outage');
    expect(
      await settled(
        githubClaimRefs({ ...context(run), git: run, mainClone: '/main' }).createRef('a', 'b'),
      ),
    ).toBe('failure:outage');
  });

  it('[ADTG-07] a second host replaces the pull request module and the rest keeps the github modules (valid)', async () => {
    const { run, seen } = scripted([[`${API}/issues/3`, '']]);
    const other: PullRequestPort = {
      ...githubPullRequests(context(run)),
      openPullOf: () => async () => Promise.resolve(ok(77)),
    };
    const joined: TrackerPort = {
      ...githubIssues(context(run)),
      ...githubClaimRefs({ ...context(run), git: run, mainClone: '/main' }),
      ...other,
      ...githubMergeQueue(context(run)),
    };
    expect(await settled(joined.openPullOf('feature'))).toBe('ok:77');
    expect(seen).toStrictEqual([]);
  });
});
