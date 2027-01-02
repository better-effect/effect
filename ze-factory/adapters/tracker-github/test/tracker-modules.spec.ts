import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { GitError, TrackerError } from '@better-effect/zf-model';
import { TRACKER_CONCERNS, TRACKER_METHODS } from '@better-effect/zf-ports';
import type { PullRequestPort, TrackerPort } from '@better-effect/zf-ports';
import {
  githubClaimRefs,
  githubIssues,
  githubMergeQueue,
  githubPullRequests,
  trackerPort,
} from '../src/index.ts';
import type { GhRun, RemoteRefs } from '../src/index.ts';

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

function refsOf(refs: readonly string[]): { readonly read: RemoteRefs; readonly seen: string[] } {
  const seen: string[] = [];
  const read: RemoteRefs = (pattern) => {
    seen.push(pattern);
    return async () => Promise.resolve(ok(refs));
  };
  return { read, seen };
}

function refsFailing(message: string): RemoteRefs {
  return () => async () =>
    Promise.resolve(err(new GitError({ message, args: [], stderr: message })));
}

const context = (run: GhRun) => ({ run, repository: REPOSITORY, trust: NO_TRUSTED_LOGINS });

describe('github tracker modules: unit tests generated from this BDD description: Given the four github modules and the factory that composes them, When each module is built with a scripted gh runner, Then it holds only the methods of its concern, sends the gh arguments of its methods, a second host can replace one module, and the pauses that an earlier start saved hold their own bucket (RSM-87)', () => {
  it('[ADTG-01] the composed trackerPort holds exactly the methods of TrackerPort and the reads and the pause of the runner (valid)', () => {
    const port = trackerPort({
      repository: REPOSITORY,
      trustedLogins: [],
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: '/bodies',
      exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
    });
    expect(Object.keys(port).toSorted()).toStrictEqual(
      [
        ...Object.keys(TRACKER_METHODS),
        'changes',
        'ciRuns',
        'ciTexts',
        'heldItems',
        'pauseUntil',
        'pausedUntil',
      ].toSorted(),
    );
  });

  it('[RSM-87] the pauses of an earlier start come back for their own rate limit bucket only (valid, invalid)', async () => {
    const spawned: (readonly string[])[] = [];
    const port = trackerPort({
      repository: REPOSITORY,
      trustedLogins: [],
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: '/bodies',
      exec: ({ args }) => {
        spawned.push(args);
        return async () => Promise.resolve(ok({ code: 0, stdout: '[]', stderr: '' }));
      },
    });
    expect(port.pausedUntil?.()).toStrictEqual({});
    const far = Date.now() + 3_600_000;
    port.pauseUntil?.({ search: far });
    expect(port.pausedUntil?.()).toStrictEqual({ search: far });
    await settled(port.comments(7));
    expect(spawned.length).toBeGreaterThan(0);
    const seen = spawned.length;
    port.pauseUntil?.({ all: far });
    expect(await settled(port.comments(7))).toContain('rate-limited');
    expect(spawned).toHaveLength(seen);
  });

  it('[ADTG-02] each module holds exactly the methods of its own concern (valid)', () => {
    const { run } = scripted([]);
    const base = context(run);
    expect(Object.keys(githubIssues(base)).toSorted()).toStrictEqual(
      [...TRACKER_CONCERNS.issues].toSorted(),
    );
    expect(
      Object.keys(githubClaimRefs({ ...base, remoteRefs: refsOf([]).read })).toSorted(),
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

  it('[ADTG-04] the claim refs module lists the claims through the git port, not with gh and not with a plain git (valid)', async () => {
    const gh = scripted([]);
    const git = refsOf(['refs/heads/claim/plan-1']);
    const port = githubClaimRefs({ ...context(gh.run), remoteRefs: git.read });
    expect(await settled(port.claimRefs())).toBe('ok:["refs/heads/claim/plan-1"]');
    expect(gh.seen).toStrictEqual([]);
    expect(git.seen).toStrictEqual(['refs/heads/claim/*']);
  });

  it('[ADTG-119] the claim refs module lists the question refs by their own pattern, and a failed read is a TrackerError (valid, exceptional)', async () => {
    const git = refsOf(['refs/heads/question/21', 'refs/heads/question/22']);
    const port = githubClaimRefs({ ...context(scripted([]).run), remoteRefs: git.read });
    expect(await settled(port.questionRefs())).toBe(
      'ok:["refs/heads/question/21","refs/heads/question/22"]',
    );
    expect(git.seen).toStrictEqual(['refs/heads/question/*']);
    const lost = githubClaimRefs({
      ...context(scripted([]).run),
      remoteRefs: refsFailing('fatal: unable to access: Connection timed out'),
    });
    expect(await settled(lost.questionRefs())).toBe('failure:outage');
  });

  it('[ADTG-07] a failed git read of the claims reaches the caller as a TrackerError of the class that its text names, and nothing is listed (invalid, exceptional)', async () => {
    const lost = githubClaimRefs({
      ...context(scripted([]).run),
      remoteRefs: refsFailing(
        'git ls-remote https://x/y.git refs/heads/claim/*: fatal: unable to access: Connection timed out',
      ),
    });
    expect(await settled(lost.claimRefs())).toBe('failure:outage');
    const refused = githubClaimRefs({
      ...context(scripted([]).run),
      remoteRefs: refsFailing('git-config-refused: main-clone: core.sshcommand'),
    });
    expect(await settled(refused.claimRefs())).toMatch(/^failure:/u);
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
        githubClaimRefs({ ...context(run), remoteRefs: refsOf([]).read }).createRef('a', 'b'),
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
      ...githubClaimRefs({ ...context(run), remoteRefs: refsOf([]).read }),
      ...other,
      ...githubMergeQueue(context(run)),
    };
    expect(await settled(joined.openPullOf('feature'))).toBe('ok:77');
    expect(seen).toStrictEqual([]);
  });

  it('[ADTG-08] the pull request module reads the labels of a pull with one issue call and decodes state, body and labels (valid)', async () => {
    const row = { number: 9, state: 'open', body: 'Closes #7', labels: [{ name: 'stage:red' }] };
    const { run, seen } = scripted([
      [`${API}/issues/9`, JSON.stringify({ ...row, pull_request: {} })],
    ]);
    expect(await settled(githubPullRequests(context(run)).pullLabels(9))).toBe(
      'ok:{"number":9,"state":"open","body":"Closes #7","labels":["stage:red"]}',
    );
    expect(seen).toStrictEqual([{ args: ['api', `${API}/issues/9`], write: false }]);
  });

  it('[ADTG-106] a label change through the composed port goes by the label name, with no read of an id and no GraphQL call (valid)', async () => {
    const sent: (readonly string[])[] = [];
    const port = trackerPort({
      repository: REPOSITORY,
      trustedLogins: [],
      command: ['gh'],
      remoteRefs: refsOf([]).read,
      bodyFolder: '/nowhere',
      exec: (input) => async () => {
        sent.push(input.args);
        return Promise.resolve(ok({ code: 0, stdout: '', stderr: '' }));
      },
    });
    expect(await settled(port.swapLabel(9, 'stage:red', 'stage:green'))).toBe('ok:undefined');
    expect(await settled(port.labelPull(9, { add: ['stage:green'], remove: ['stage:red'] }))).toBe(
      'ok:undefined',
    );
    const edit = ['issue', 'edit', '9', '-R', REPOSITORY];
    expect(sent).toStrictEqual([
      [...edit, '--remove-label', 'stage:red', '--add-label', 'stage:green'],
      ['api', '-X', 'POST', `${API}/issues/9/labels`, '-f', 'labels[]=stage:green'],
      ['api', '-X', 'DELETE', `${API}/issues/9/labels/stage%3Ared`],
    ]);
  });

  it('[ADTG-09] labelPull posts the added labels in one call and deletes each removed label with its name encoded (valid)', async () => {
    const { run, seen } = scripted([]);
    const port = githubPullRequests(context(run));
    expect(await settled(port.labelPull(9, { add: ['stage:green'], remove: ['stage:red'] }))).toBe(
      'ok:undefined',
    );
    expect(seen).toStrictEqual([
      {
        args: ['api', '-X', 'POST', `${API}/issues/9/labels`, '-f', 'labels[]=stage:green'],
        write: true,
      },
      { args: ['api', '-X', 'DELETE', `${API}/issues/9/labels/stage%3Ared`], write: true },
    ]);
    seen.length = 0;
    expect(await settled(port.labelPull(9, { add: [], remove: [] }))).toBe('ok:undefined');
    expect(seen).toStrictEqual([]);
  });

  it('[ADTG-11] pullLabels of an issue number, a row with no pull_request, fails as unrecognized (invalid)', async () => {
    const { run } = scripted([
      [`${API}/issues/5`, JSON.stringify({ number: 5, state: 'open', body: 'x', labels: [] })],
    ]);
    expect(await settled(githubPullRequests(context(run)).pullLabels(5))).toBe(
      'failure:unrecognized',
    );
  });

  it('[ADTG-12] a removed label that is already gone (HTTP 404) counts as done, and an outage of the post reaches the caller (exceptional)', async () => {
    const gone: GhRun = (args) => async () =>
      args.includes('DELETE')
        ? Promise.resolve(
            err(
              new TrackerError({
                message: 'gh: Not Found (HTTP 404)',
                class: 'unrecognized',
                status: 404,
                write: true,
              }),
            ),
          )
        : Promise.resolve(ok(''));
    expect(
      await settled(
        githubPullRequests(context(gone)).labelPull(9, { add: [], remove: ['stage:red'] }),
      ),
    ).toBe('ok:undefined');
    expect(
      await settled(
        githubPullRequests(context(broken())).labelPull(9, { add: ['stage:red'], remove: [] }),
      ),
    ).toBe('failure:outage');
  });

  it('[ADTG-13] a removed label whose DELETE fails with 403 or 500 reaches the caller, and only 404 counts as done (invalid)', async () => {
    const refusing =
      (status: number, failureClass: 'permission-denied' | 'outage'): GhRun =>
      (args) =>
      async () =>
        args.includes('DELETE')
          ? Promise.resolve(
              err(
                new TrackerError({
                  message: `gh: HTTP ${String(status)}`,
                  class: failureClass,
                  status,
                  write: true,
                }),
              ),
            )
          : Promise.resolve(ok(''));
    const change = { add: [], remove: ['stage:red'] };
    expect(
      await settled(
        githubPullRequests(context(refusing(403, 'permission-denied'))).labelPull(9, change),
      ),
    ).toBe('failure:permission-denied');
    expect(
      await settled(githubPullRequests(context(refusing(500, 'outage'))).labelPull(9, change)),
    ).toBe('failure:outage');
  });

  it('[ADTG-38] the tracker port decodes trusted on the comments, the reviews and the review comments of a pull from the canned gh answers (valid)', async () => {
    const line = (rows: readonly unknown[]) => rows.map((row) => JSON.stringify(row)).join('\n');
    const { run } = scripted([
      [
        `${API}/pulls/9/reviews`,
        line([
          { id: 1, user: { login: 'alice' }, author_association: 'MEMBER', state: 'APPROVED' },
          { id: 2, user: { login: 'eve' }, author_association: 'NONE', state: 'APPROVED' },
        ]),
      ],
      [
        `${API}/pulls/9/comments`,
        line([
          {
            id: 3,
            user: { login: 'bot' },
            author_association: 'NONE',
            created_at: '2026-12-18T10:00:00Z',
          },
          {
            id: 4,
            user: { login: 'eve' },
            author_association: 'CONTRIBUTOR',
            created_at: '2026-12-18T10:00:00Z',
          },
        ]),
      ],
      [`${API}/pulls/9/commits`, ''],
      [
        `api ${API}/pulls/9`,
        JSON.stringify({
          number: 9,
          user: { login: 'alice' },
          author_association: 'OWNER',
          head: { ref: 'issue-7', sha: 'a'.repeat(40), repo: { full_name: 'octo/repo' } },
        }),
      ],
    ]);
    const base = { ...context(run), trust: { trustedLogins: ['bot'] } };
    const result = await githubPullRequests(base).pull(9)({});
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.trusted).toBe(true);
    expect(result.value.headRepository).toBe('octo/repo');
    expect(result.value.reviews.map((review) => [review.author, review.trusted])).toStrictEqual([
      ['alice', true],
      ['eve', false],
    ]);
    expect(
      result.value.reviewComments.map((comment) => [comment.author, comment.trusted]),
    ).toStrictEqual([
      ['bot', true],
      ['eve', false],
    ]);
  });

  it('[ADTG-60] queuePull with the head that the checks approved merges with that head and reads no new head, so a commit that came later is refused by the tracker (valid, exceptional)', async () => {
    const { run, seen } = scripted([]);
    const head = 'c'.repeat(40);
    expect(await settled(githubMergeQueue(context(run)).queuePull(9, head))).toBe('ok:undefined');
    expect(seen).toHaveLength(1);
    expect(seen[0]?.args).toContain('--match-head-commit');
    expect(seen[0]?.args.at(-1)).toBe(head);
  });

  it('[ADTG-61] openPullOf asks for the cross-repository flag and takes the first pull of the own repository, so a pull of a fork with the same branch name is not taken (valid, invalid)', async () => {
    const { run, seen } = scripted([['--head', '77\n']]);
    const found = await githubPullRequests(context(run)).openPullOf('issue-7')({});
    expect(found).toStrictEqual({ kind: 'ok', value: 77 });
    const args = seen[0]?.args ?? [];
    expect(args[args.indexOf('--json') + 1]).toBe('number,isCrossRepository');
    expect(args.at(-1)).toBe('[.[] | select(.isCrossRepository == false)][0].number');
    const none = scripted([['--head', 'null\n']]);
    const absent = await githubPullRequests(context(none.run)).openPullOf('issue-7')({});
    expect(absent).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[ADTG-36] endedPullOf asks for the pulls of the branch that are no cross-repository pulls, answers the newest ended one, and answers nothing while an own pull is open (valid, invalid)', async () => {
    const row = (number: number, state: string, repo: string, closed: string | null) =>
      JSON.stringify({
        number,
        state,
        closedAt: closed,
        mergedAt: state === 'MERGED' ? closed : null,
        headRepository: repo,
        author: 'octo',
        association: 'OWNER',
      });
    const rows = [
      row(40, 'CLOSED', REPOSITORY, '2026-12-01T10:00:00Z'),
      row(42, 'MERGED', REPOSITORY, '2026-12-03T10:00:00Z'),
      row(43, 'CLOSED', 'eve/repo', '2026-12-04T10:00:00Z'),
    ].join('\n');
    const { run, seen } = scripted([['/pulls?head=', rows]]);
    const found = await githubPullRequests(context(run)).endedPullOf('issue-7')({});
    expect(found).toStrictEqual({
      kind: 'ok',
      value: {
        number: 42,
        state: 'merged',
        closedAt: '2026-12-03T10:00:00Z',
        mergedAt: '2026-12-03T10:00:00Z',
        headRepository: REPOSITORY,
        crossRepository: false,
      },
    });
    const args = seen[0]?.args.join(' ') ?? '';
    expect(args).toContain(
      `/pulls?head=${encodeURIComponent(`${REPOSITORY.split('/')[0] ?? ''}:issue-7`)}&state=all&per_page=100`,
    );
    expect(args.startsWith('api ')).toBe(true);
    expect(args).not.toContain('authorAssociation');
    expect(args).toContain('association: .author_association');
    expect(args).toContain('author: .user.login');
    expect(args).toContain('select(.head.repo.full_name == .base.repo.full_name)');
    expect(seen[0]?.write).toBe(false);
    const withOpen = scripted([['/pulls?head=', `${rows}\n${row(44, 'OPEN', REPOSITORY, null)}`]]);
    const blocked = await githubPullRequests(context(withOpen.run)).endedPullOf('issue-7')({});
    expect(blocked).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[ADTG-36B] endedPullOf keeps only the pulls of a trusted author: a newer closed pull of a stranger is skipped, a trusted login of the config counts, and a stranger alone gives nothing (invalid, valid)', async () => {
    const row = (number: number, author: string, association: string) =>
      JSON.stringify({
        number,
        state: 'CLOSED',
        closedAt: `2026-12-0${String(number - 40)}T10:00:00Z`,
        mergedAt: null,
        headRepository: REPOSITORY,
        author,
        association,
      });
    const mixed = scripted([
      ['/pulls?head=', `${row(41, 'octo', 'OWNER')}\n${row(42, 'eve', 'NONE')}`],
    ]);
    const kept = await githubPullRequests(context(mixed.run)).endedPullOf('issue-7')({});
    expect(kept.kind === 'ok' ? kept.value?.number : kept.kind).toBe(41);
    const stranger = scripted([['/pulls?head=', row(42, 'eve', 'NONE')]]);
    expect(
      await githubPullRequests(context(stranger.run)).endedPullOf('issue-7')({}),
    ).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    const listed = githubPullRequests({
      ...context(stranger.run),
      trust: { trustedLogins: ['Eve'] },
    });
    const bot = await listed.endedPullOf('issue-7')({});
    expect(bot.kind === 'ok' ? bot.value?.number : bot.kind).toBe(42);
    const noAuthor = scripted([
      [
        '/pulls?head=',
        JSON.stringify({
          number: 43,
          state: 'CLOSED',
          closedAt: '2026-12-03T10:00:00Z',
          headRepository: REPOSITORY,
        }),
      ],
    ]);
    expect(
      await githubPullRequests(context(noAuthor.run)).endedPullOf('issue-7')({}),
    ).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
  });

  it('[ADTG-36C] endedPullOf gives the base branch of the ended pull, and leaves it out when the answer does not name it (valid, exceptional)', async () => {
    const row = {
      number: 42,
      state: 'MERGED',
      closedAt: '2026-12-03T10:00:00Z',
      mergedAt: '2026-12-03T10:00:00Z',
      headRepository: REPOSITORY,
      author: 'octo',
      association: 'OWNER',
    };
    const named = scripted([['/pulls?head=', JSON.stringify({ ...row, baseBranch: 'release' })]]);
    expect(await githubPullRequests(context(named.run)).endedPullOf('issue-7')({})).toMatchObject({
      kind: 'ok',
      value: { number: 42, baseBranch: 'release' },
    });
    expect(named.seen[0]?.args.join(' ')).toContain('baseBranch: .base.ref');
    const bare = scripted([['/pulls?head=', JSON.stringify({ ...row, baseBranch: null })]]);
    const found = await githubPullRequests(context(bare.run)).endedPullOf('issue-7')({});
    expect(found).toMatchObject({ kind: 'ok', value: { number: 42 } });
    expect(found).not.toHaveProperty('value.baseBranch');
  });

  it('[ADTG-37] endedPullOf drops a pull whose head repository is another repository or unnamed, answers nothing for an empty list, and fails on a row it cannot read (exceptional)', async () => {
    const foreign = JSON.stringify({
      number: 5,
      state: 'CLOSED',
      closedAt: '2026-12-01T10:00:00Z',
      mergedAt: null,
      headRepository: 'eve/repo',
    });
    const unnamed = JSON.stringify({
      number: 6,
      state: 'CLOSED',
      closedAt: '2026-12-01T10:00:00Z',
    });
    const dropped = scripted([['/pulls?head=', `${foreign}\n${unnamed}`]]);
    expect(await githubPullRequests(context(dropped.run)).endedPullOf('issue-7')({})).toStrictEqual(
      {
        kind: 'ok',
        value: undefined,
      },
    );
    const empty = scripted([['/pulls?head=', '']]);
    expect(await githubPullRequests(context(empty.run)).endedPullOf('issue-7')({})).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    const bad = scripted([['/pulls?head=', '{"number":"x"}']]);
    const failed = await githubPullRequests(context(bad.run)).endedPullOf('issue-7')({});
    expect(failed.kind).toBe('failure');
  });

  it('[ADTG-08B] groupRuns reads the merge-group runs of the PR with one bounded api call, keeps the runs of the newest queue branch before the removal, and decodes each row (valid)', async () => {
    const rows = [
      JSON.stringify({ name: 'CI', conclusion: 'failure', runId: 501 }),
      JSON.stringify({ name: 'lint', conclusion: 'pending', runId: 502 }),
    ].join('\n');
    const { run, seen } = scripted([['actions/runs', rows]]);
    const removed = '2026-12-18T10:00:00Z';
    expect(await settled(githubMergeQueue(context(run)).groupRuns(9, removed))).toBe(
      'ok:[{"name":"CI","conclusion":"failure","runId":501},{"name":"lint","conclusion":"pending","runId":502}]',
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]?.write).toBe(false);
    expect(seen[0]?.args.slice(0, 2)).toStrictEqual([
      'api',
      `${API}/actions/runs?event=merge_group&per_page=100&created=%3C%3D2026-12-18T10%3A00%3A00Z`,
    ]);
    const jq = seen[0]?.args[3] ?? '';
    expect(jq).toContain('limit(50;');
    expect(jq).toContain('pr-9-');
    expect(jq).toContain('(max_by(.created_at) | .head_branch) as $newest');
    expect(jq).toContain('select(.head_branch == $newest)');
    expect(jq).toContain(`.created_at <= "${removed}"`);
  });

  it('[ADTG-108] groupRuns starts its page at the removal time, with the time encoded so a plus sign of an offset stays a plus sign (valid, invalid)', async () => {
    const { run, seen } = scripted([['actions/runs', '']]);
    await settled(githubMergeQueue(context(run)).groupRuns(9, '2026-12-18T10:00:00+00:00'));
    expect(seen[0]?.args[1]).toBe(
      `${API}/actions/runs?event=merge_group&per_page=100&created=%3C%3D2026-12-18T10%3A00%3A00%2B00%3A00`,
    );
  });

  it('[ADTG-40] groupRuns refuses a time that is not a time without a gh call, fails with the class of a failed call, and refuses an unreadable row (invalid)', async () => {
    const { run, seen } = scripted([]);
    expect(await settled(githubMergeQueue(context(run)).groupRuns(9, '" or true; "'))).toBe(
      'failure:unrecognized',
    );
    expect(seen).toStrictEqual([]);
    expect(
      await settled(githubMergeQueue(context(broken())).groupRuns(9, '2026-12-18T10:00:00Z')),
    ).toBe('failure:outage');
    const bad = scripted([['actions/runs', 'not json']]);
    expect(
      await settled(githubMergeQueue(context(bad.run)).groupRuns(9, '2026-12-18T10:00:00Z')),
    ).toBe('failure:unrecognized');
    const none = scripted([]);
    expect(
      await settled(githubMergeQueue(context(none.run)).groupRuns(9, '2026-12-18T10:00:00Z')),
    ).toBe('ok:[]');
  });

  it('[ADTG-39] groupRuns says that the run of the group is not among the newest 100 runs when the page is full and no row fits, and the jq names that case (exceptional)', async () => {
    const note = JSON.stringify({ notFound: 100 });
    const { run, seen } = scripted([['actions/runs', note]]);
    const result = await githubMergeQueue(context(run)).groupRuns(9, '2026-12-18T10:00:00Z')({});
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.message : '').toBe(
      'the merge group run of PR #9 is not among the newest 100 merge group runs',
    );
    expect(result.kind === 'failure' ? result.error.class : '').toBe('unrecognized');
    const jq = seen[0]?.args[3] ?? '';
    expect(jq).toContain('{notFound: ($all | length)}');
    expect(jq).toContain('>= 100');
  });
});
