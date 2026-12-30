import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import { classOf, githubIssues, githubPullRequests } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';

const REPOSITORY = 'octo/repo';
const API = `repos/${REPOSITORY}`;
const THREAD = 'PRRT_kwDOabc123';

interface Seen {
  readonly args: readonly string[];
  readonly write: boolean;
  readonly body?: string | undefined;
}

function scripted(answers: readonly (readonly [string, string])[]): {
  readonly run: GhRun;
  readonly seen: Seen[];
} {
  const seen: Seen[] = [];
  const run: GhRun = (args, options) => {
    seen.push({
      args,
      write: options.write,
      ...(options.body === undefined ? {} : { body: options.body }),
    });
    const line = args.join(' ');
    const found = answers.find(([key]) => line.includes(key));
    return async () => Promise.resolve(ok(found === undefined ? '' : found[1]));
  };
  return { run, seen };
}

function failing(message: string, status: number | undefined, write: boolean): GhRun {
  return () => async () =>
    Promise.resolve(err(new TrackerError({ message, class: 'unrecognized', status, write })));
}

async function settled<A>(operation: Op<A, TrackerError>): Promise<string> {
  const result = await operation({});
  if (result.kind === 'ok') return `ok:${JSON.stringify(result.value)}`;
  return result.kind === 'failure'
    ? `failure:${result.error.class}:${result.error.message}`
    : result.kind;
}

const context = (run: GhRun) => ({ run, repository: REPOSITORY, trust: NO_TRUSTED_LOGINS });

const THREADS_QUERY =
  'query($endCursor:String){repository(owner:"octo",name:"repo"){pullRequest(number:9){reviewThreads(first:100,after:$endCursor){nodes{id isResolved path first:comments(first:1){nodes{author{login} body createdAt}} recent:comments(last:20){nodes{author{login} body createdAt}}} pageInfo{hasNextPage endCursor}}}}}';
const THREADS_FILTER =
  '.data.repository.pullRequest.reviewThreads.nodes[]|{id,isResolved,path,first:(.first.nodes[0]|{author:(.author.login // ""),body:(.body // ""),createdAt:(.createdAt // "")}),recent:[.recent.nodes[]|{author:(.author.login // ""),body:(.body // ""),createdAt:(.createdAt // "")}]}';
const HISTORY_QUERY =
  'query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){newest:userContentEdits(first:30){totalCount nodes{id editedAt diff}} oldest:userContentEdits(last:1){nodes{id editedAt diff}}}}}';
const HISTORY_FILTER =
  '.data.repository.issue | {totalCount: (.newest.totalCount // 0), edits: (((.newest.nodes // []) + (.oldest.nodes // [])) | unique_by(.id) | sort_by(.editedAt) | map({editedAt, text: (.diff // "")}))}';

const ROW = {
  id: THREAD,
  isResolved: false,
  path: 'src/a.ts',
  first: { author: 'bot', body: 'please rename', createdAt: '2026-12-18T10:00:00Z' },
  recent: [
    { author: 'bot', body: 'please rename', createdAt: '2026-12-18T10:00:00Z' },
    { author: 'octo', body: 'done in abc', createdAt: '2026-12-18T10:05:00Z' },
  ],
};

describe('github review thread calls: unit tests generated from this BDD description: Given the pull request module and the issue module on a scripted gh runner, When a thread is listed, replied to, resolved or reopened, a PR is converted to draft or the body history is read, or a thread is listed while a bot acts for a login, Then the exact gh argument list is sent, only that bot reads as its login, no token or shell string is used, and a failure reaches the caller with its class', () => {
  it('[ADTH-01] reviewThreads pages the GraphQL query of the PR and decodes the threads with the first and the recent comments (valid)', async () => {
    const { run, seen } = scripted([['graphql', `${JSON.stringify(ROW)}\n`]]);
    expect(await settled(githubPullRequests(context(run)).reviewThreads(9))).toBe(
      `ok:[${JSON.stringify(ROW)}]`,
    );
    expect(seen).toStrictEqual([
      {
        args: [
          'api',
          'graphql',
          '--paginate',
          '-f',
          `query=${THREADS_QUERY}`,
          '--jq',
          THREADS_FILTER,
        ],
        write: false,
      },
    ]);
  });

  it('[ADTH-20] with a bot that acts for a login the query asks for the kind of the author, and only that bot reads as the login (valid, invalid)', async () => {
    const rows = {
      ...ROW,
      first: { ...ROW.first, author: 'runner-app[bot]' },
      recent: ['runner-app', 'other[bot]'].map((author) => ({ ...ROW.first, author })),
    };
    const { run, seen } = scripted([['graphql', `${JSON.stringify(rows)}\n`]]);
    const trust = { trustedLogins: [], actsFor: { 'runner-app[bot]': 'octo' } };
    const done = await settled(githubPullRequests({ ...context(run), trust }).reviewThreads(9));
    expect(done).toContain('"first":{"author":"octo"');
    expect(done).toContain('"author":"runner-app"');
    expect(done).toContain('"author":"other[bot]"');
    expect(seen[0]?.args[4]).toContain('author{login __typename}');
    expect(seen[0]?.args[6]).toContain('if .author.__typename=="Bot" then "[bot]"');
  });

  it('[ADTH-02] replyThread sends the thread node id and the body file, never the body in an argument (valid)', async () => {
    const { run, seen } = scripted([]);
    expect(
      await settled(githubPullRequests(context(run)).replyThread(THREAD, 'Fixed in abc1234')),
    ).toBe('ok:undefined');
    expect(seen).toStrictEqual([
      {
        args: [
          'api',
          'graphql',
          '-f',
          'query=mutation($id:ID!,$body:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$id,body:$body}){comment{id}}}',
          '-f',
          `id=${THREAD}`,
          '-F',
          'body=@{body-file}',
        ],
        write: true,
        body: 'Fixed in abc1234',
      },
    ]);
  });

  it('[ADTH-03] resolveThread and unresolveThread send their own mutation with the thread node id (valid)', async () => {
    const { run, seen } = scripted([]);
    const port = githubPullRequests(context(run));
    expect(await settled(port.resolveThread(THREAD))).toBe('ok:undefined');
    expect(await settled(port.unresolveThread(THREAD))).toBe('ok:undefined');
    expect(seen).toStrictEqual([
      {
        args: [
          'api',
          'graphql',
          '-f',
          'query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}',
          '-f',
          `id=${THREAD}`,
        ],
        write: true,
      },
      {
        args: [
          'api',
          'graphql',
          '-f',
          'query=mutation($id:ID!){unresolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}',
          '-f',
          `id=${THREAD}`,
        ],
        write: true,
      },
    ]);
  });

  it('[ADTH-04] convertToDraft reads the node id of the PR, then sends the convertPullRequestToDraft mutation (valid)', async () => {
    const { run, seen } = scripted([[`${API}/pulls/9`, 'PR_kwDOnode9\n']]);
    expect(await settled(githubPullRequests(context(run)).convertToDraft(9))).toBe('ok:undefined');
    expect(seen).toStrictEqual([
      { args: ['api', `${API}/pulls/9`, '--jq', '.node_id'], write: false },
      {
        args: [
          'api',
          'graphql',
          '-f',
          'query=mutation($id:ID!){convertPullRequestToDraft(input:{pullRequestId:$id}){pullRequest{isDraft}}}',
          '-f',
          'id=PR_kwDOnode9',
        ],
        write: true,
      },
    ]);
  });

  it('[ADTH-05] bodyHistory sends the query for the newest 30 edits and the oldest one of the issue and decodes the total and the edits, oldest first (valid)', async () => {
    const history = {
      totalCount: 45,
      edits: [
        { editedAt: '2026-12-01T10:00:00Z', text: 'first body' },
        { editedAt: '2026-12-02T10:00:00Z', text: 'second body' },
      ],
    };
    const { run, seen } = scripted([['graphql', `${JSON.stringify(history)}\n`]]);
    expect(await settled(githubIssues(context(run)).bodyHistory(7))).toBe(
      `ok:${JSON.stringify(history)}`,
    );
    expect(seen).toStrictEqual([
      {
        args: [
          'api',
          'graphql',
          '-f',
          `query=${HISTORY_QUERY}`,
          '-f',
          'o=octo',
          '-f',
          'r=repo',
          '-F',
          'n=7',
          '--jq',
          HISTORY_FILTER,
        ],
        write: false,
      },
    ]);
  });

  it('[ADTH-06] an issue body with no edit gives an empty history, and a PR with no thread gives an empty list (valid)', async () => {
    const empty = scripted([['graphql', '{"totalCount":0,"edits":[]}\n']]);
    expect(await settled(githubIssues(context(empty.run)).bodyHistory(7))).toBe(
      'ok:{"totalCount":0,"edits":[]}',
    );
    const { run } = scripted([]);
    expect(await settled(githubPullRequests(context(run)).reviewThreads(9))).toBe('ok:[]');
  });

  it('[ADTH-07] a thread row with no id, and an edit row with no date, fail as unrecognized (invalid)', async () => {
    const badThread = scripted([['graphql', `${JSON.stringify({ isResolved: false })}\n`]]);
    expect(await settled(githubPullRequests(context(badThread.run)).reviewThreads(9))).toBe(
      'failure:unrecognized:unreadable gh output: review threads',
    );
    const badEdit = scripted([
      ['graphql', `${JSON.stringify({ totalCount: 1, edits: [{ text: 'x' }] })}\n`],
    ]);
    expect(await settled(githubIssues(context(badEdit.run)).bodyHistory(7))).toBe(
      'failure:unrecognized:unreadable gh output: body history',
    );
    const plainText = scripted([['graphql', 'not json\n']]);
    expect(await settled(githubPullRequests(context(plainText.run)).reviewThreads(9))).toBe(
      'failure:unrecognized:unreadable gh output: review threads',
    );
  });

  it('[ADTH-08] an empty node id answer of the PR fails the draft conversion before any write (invalid)', async () => {
    const { run, seen } = scripted([]);
    expect(await settled(githubPullRequests(context(run)).convertToDraft(9))).toBe(
      'failure:unrecognized:unreadable gh output: pull request node id',
    );
    expect(seen.filter((call) => call.write)).toStrictEqual([]);
  });

  it('[ADTH-09] a gh error of a thread write, a draft conversion and a thread list reaches the caller with its class and message (exceptional)', async () => {
    const run = failing('gh: Could not resolve to a node (HTTP 404)', 404, true);
    const port = githubPullRequests(context(run));
    const lost = 'failure:unrecognized:gh: Could not resolve to a node (HTTP 404)';
    expect(await settled(port.resolveThread(THREAD))).toBe(lost);
    expect(await settled(port.unresolveThread(THREAD))).toBe(lost);
    expect(await settled(port.replyThread(THREAD, 'x'))).toBe(lost);
    expect(await settled(port.reviewThreads(9))).toBe(lost);
    expect(await settled(port.convertToDraft(9))).toBe(lost);
    expect(await settled(githubIssues(context(run)).bodyHistory(7))).toBe(lost);
  });

  it('[ADTH-10] a GraphQL answer with no HTTP status is classed by its error type: a NOT_FOUND or UNPROCESSABLE write is an invalid transition and a FORBIDDEN is a permission denied (valid)', () => {
    const answer = (type: string, message: string) => ({
      code: 1,
      stdout: `{"data":{"resolveReviewThread":null},"errors":[{"type":"${type}","message":"${message}"}]}`,
      stderr: `gh: ${message}`,
    });
    expect(classOf(answer('NOT_FOUND', 'Could not resolve to a node'), true)).toBe(
      'invalid-transition',
    );
    expect(classOf(answer('UNPROCESSABLE', 'Pull request is in draft state'), true)).toBe(
      'invalid-transition',
    );
    expect(classOf(answer('FORBIDDEN', 'Resource not accessible by integration'), true)).toBe(
      'permission-denied',
    );
    expect(classOf(answer('FORBIDDEN', 'Resource not accessible by integration'), false)).toBe(
      'permission-denied',
    );
  });

  it('[ADTH-11] the message of the error alone decides when the answer has no type, and a read of a missing node stays unrecognized (invalid)', () => {
    const text = (stderr: string) => ({ code: 1, stdout: '', stderr });
    expect(
      classOf(text('gh: Could not resolve to a PullRequest with the number of 9.'), true),
    ).toBe('invalid-transition');
    expect(
      classOf(text('gh: Could not resolve to a PullRequest with the number of 9.'), false),
    ).toBe('unrecognized');
  });

  it('[ADTH-12] an error type that is not known keeps the old classes, ambiguous for a write and unrecognized for a read, and a rate limit stays a rate limit (exceptional)', () => {
    const answer = (type: string, message: string) => ({
      code: 1,
      stdout: `{"errors":[{"type":"${type}","message":"${message}"}]}`,
      stderr: `gh: ${message}`,
    });
    expect(classOf(answer('INTERNAL', 'Something went wrong'), true)).toBe('ambiguous-write');
    expect(classOf(answer('INTERNAL', 'Something went wrong'), false)).toBe('unrecognized');
    expect(classOf(answer('RATE_LIMITED', 'API rate limit exceeded'), true)).toBe('rate-limited');
  });
});
