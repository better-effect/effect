import { isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import {
  EMPTY_MEMORY,
  NO_STORE,
  boardStatus,
  delayAfter,
  factoryBoardState,
  mergeComments,
  readKindOf,
  readOnce,
  runPolling,
} from '../src/index.ts';
import type {
  BoardComment,
  FetchInit,
  FetchLike,
  PollDeps,
  PullFacts,
  ReadDeps,
  ReadFailure,
  ReaderMemory,
} from '../src/index.ts';
import { DAY_MS, FULL_READ_MS, MAX_PAGES, POLL_MS, STALE_MS } from '../src/config.ts';

const NOW = Date.parse('2026-12-21T18:52:00Z');
const SECOND_MS = 1000;
const RESET_MS = NOW + 3_000_000;
const WEEK_MS = 604_800_000;
const API = 'https://api.github.com';
const OWN = 'http://127.0.0.1:4180/api';
const HEAD = '7bf2a9e2c588324a513bdacaaf0ddf9e795308e4';
const CLAIM_BODY =
  'CLAIM stage=red worker=valorkin/mac/hd-worker-1 model=gpt-6-luna lease-until=2026-12-21T19:21:48Z step=in-red head=none run=valorkin/mac/hd-worker-1@20261221T173253Z';

interface Call {
  readonly url: string;
  readonly init: FetchInit;
}

type Handler = (call: Call) => Response | Error;
type CallKind = 'repo' | 'sweep' | 'graphql';

function kindOf(url: string): CallKind {
  const path = new URL(url).pathname;
  if (path.endsWith('/graphql')) return 'graphql';
  return path.endsWith('/issues/comments') ? 'repo' : 'sweep';
}

async function settle(answer: Response | Error): Promise<Response> {
  return answer instanceof Error ? await Promise.reject(answer) : answer;
}

function fakeFetch(handler: Handler): { readonly fetch: FetchLike; readonly calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    const call = { url, init };
    calls.push(call);
    return settle(handler(call));
  };
  return { fetch, calls };
}

function limits(): Record<string, string> {
  return {
    'x-ratelimit-remaining': '4711',
    'x-ratelimit-limit': '5000',
    'x-ratelimit-reset': String(RESET_MS / SECOND_MS),
  };
}

function json(
  body: unknown,
  headers: Readonly<Record<string, string>> = limits(),
  status = 200,
): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function empty(status: number, headers: Readonly<Record<string, string>> = limits()): Response {
  return new Response(null, { status, headers });
}

function restOf(comment: BoardComment): Record<string, unknown> {
  return {
    id: comment.id,
    body: comment.body,
    created_at: comment.createdAt,
    updated_at: comment.updatedAt,
    user: { login: comment.author },
    issue_url: `${API}/repos/better-effect/effect/issues/${String(comment.issue)}`,
    html_url: comment.url,
  };
}

function make(
  id: number,
  issue: number,
  body: string,
  updatedAt: string,
  createdAt: string = updatedAt,
): BoardComment {
  return {
    id,
    issue,
    author: 'valorkin',
    createdAt,
    updatedAt,
    url: `https://github.com/better-effect/effect/issues/${String(issue)}#issuecomment-${String(id)}`,
    body,
  };
}

const C1 = make(1, 384, 'a first comment', '2026-12-21T18:40:00Z');
const C2 = make(2, 385, CLAIM_BODY, '2026-12-21T18:50:00Z');
const C3 = make(3, 384, 'a third comment', '2026-12-21T18:51:30Z');
const START = make(
  9001,
  3050,
  'CONTRIBUTE START 2026-12-19T10:00:00Z start=valorkin/mac@20261219T100000Z login=valorkin machine=mac prefix=hd slots=hd-worker-1:codex:gpt-6-luna',
  '2026-12-19T10:00:00Z',
);

function contextsOf(): readonly unknown[] {
  return [{ __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' }];
}

function gqlPull(
  number: number,
  contexts: readonly unknown[] = contextsOf(),
): Record<string, unknown> {
  return {
    number,
    title: 'chore(sync): the sync pack',
    url: `https://github.com/better-effect/effect/pull/${String(number)}`,
    isDraft: false,
    updatedAt: '2026-12-21T18:48:00Z',
    body: 'Closes #3024',
    headRefOid: HEAD,
    author: { login: 'valorkin' },
    labels: { nodes: [{ name: 'stage:green' }] },
    closingIssuesReferences: {
      nodes: [
        {
          number: 3024,
          title: 'chore(sync): the sync pack',
          labels: { nodes: [{ name: 'stage:green' }] },
        },
      ],
    },
    commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: contexts } } } }] },
  };
}

function expectedPull(number: number): PullFacts {
  return {
    number,
    title: 'chore(sync): the sync pack',
    url: `https://github.com/better-effect/effect/pull/${String(number)}`,
    author: 'valorkin',
    draft: false,
    labels: ['stage:green'],
    headSHA: HEAD,
    updatedAt: '2026-12-21T18:48:00Z',
    body: 'Closes #3024',
    closing: [{ number: 3024, title: 'chore(sync): the sync pack', labels: ['stage:green'] }],
    checks: [{ name: 'build', state: 'passed' }],
    verdict: undefined,
  };
}

interface GqlOptions {
  readonly pulls?: readonly unknown[];
  readonly sweepLog?: number;
  readonly issues?: readonly { number: number; title: string; labels: readonly string[] }[];
  readonly waiting?: number;
  readonly total?: number;
  readonly errors?: readonly unknown[];
}

function gql(options: GqlOptions = {}): unknown {
  const aliases = Object.fromEntries(
    (options.issues ?? []).map((item) => [
      `i${String(item.number)}`,
      {
        number: item.number,
        title: item.title,
        labels: { nodes: item.labels.map((name) => ({ name })) },
      },
    ]),
  );
  return {
    data: {
      repository: {
        pullRequests: {
          ...(options.total === undefined ? {} : { totalCount: options.total }),
          nodes: options.pulls ?? [],
        },
        sweepLog: { nodes: options.sweepLog === undefined ? [] : [{ number: options.sweepLog }] },
        ...aliases,
      },
      ...(options.waiting === undefined ? {} : { waiting: { issueCount: options.waiting } }),
    },
    ...(options.errors === undefined ? {} : { errors: options.errors }),
  };
}

interface Routes {
  readonly repo?: (call: Call, index: number) => Response | Error;
  readonly sweep?: (call: Call, index: number) => Response | Error;
  readonly graphql?: (call: Call, index: number) => Response | Error;
}

function routed(routes: Routes = {}): Handler {
  const counts: Record<CallKind, number> = { repo: 0, sweep: 0, graphql: 0 };
  return (call) => {
    const kind = kindOf(call.url);
    const index = counts[kind];
    counts[kind] += 1;
    const route = routes[kind];
    if (route !== undefined) return route(call, index);
    return kind === 'graphql' ? json(gql({ sweepLog: 3050 })) : json([]);
  };
}

function marked(): Record<string, string> {
  return { ...limits(), 'x-factory-board': 'unreachable' };
}

function depsOf(fetch: FetchLike, now: number = NOW): ReadDeps {
  return { fetch, now: () => now, apiRoot: API };
}

function held(overrides: Partial<ReaderMemory> = {}): ReaderMemory {
  return {
    comments: [C1, C2],
    pulls: [expectedPull(1)],
    issues: [],
    sweepLog: 3050,
    questionsWaiting: 4,
    pullsTotal: undefined,
    etag: undefined,
    lastFullAt: NOW - POLL_MS,
    status: { lastOkAt: NOW, failure: undefined, limit: undefined, nextAt: NOW + POLL_MS },
    ...overrides,
  };
}

function partsOf(url: string): { readonly path: string; readonly params: Record<string, string> } {
  const parsed = new URL(url);
  return {
    path: `${parsed.origin}${parsed.pathname}`,
    params: Object.fromEntries(parsed.searchParams),
  };
}

function headerOf(call: Call | undefined, name: string): string | undefined {
  return call?.init.headers[name];
}

function bodyOf(call: Call | undefined): {
  readonly query: string | undefined;
  readonly variables: unknown;
} {
  const parsed: unknown = JSON.parse(call?.init.body ?? 'null');
  return {
    query: propertyOf(parsed, 'query', isString),
    variables: propertyOf(parsed, 'variables', isRecord),
  };
}

function urlAt(calls: readonly Call[], index: number): string {
  return calls.at(index)?.url ?? '';
}

function queryOf(call: Call | undefined): string {
  return bodyOf(call).query ?? '';
}

function expectRequestShape(calls: readonly Call[]): void {
  for (const call of calls) {
    expect(headerOf(call, 'Authorization')).toBeUndefined();
    expect(headerOf(call, 'Accept')).toBe('application/vnd.github+json');
    expect(call.init.cache).toBe('no-store');
    expect(call.init.redirect).toBe('error');
    expect(call.init.method).toBe(kindOf(call.url) === 'graphql' ? 'POST' : 'GET');
  }
}

function failureOf(memory: ReaderMemory): ReadFailure | undefined {
  return memory.status.failure;
}

describe('factory board reader: unit tests generated from this BDD description: Given a fake fetch that answers the comments of the repository, the comments of the sweep log and one GraphQL query, an api root, an input clock and the memory of the reader, When the reader reads once or polls, Then the first read sends the paged comment reads with no Authorization header, the sweep log read of 7 days and one GraphQL call (FBR-01); a delta read sends since with the newest update and If-None-Match and one GraphQL call, and a 304 keeps the data (FBR-02); after 10 minutes a full read runs and a deleted comment is gone (FBR-03); a 401 keeps the data and the status is LIVE up to 90 seconds and then STALE (FBR-04); a 403 or 429 waits until the reset (FBR-05); a network failure keeps the data (FBR-06); a hidden tab sends no read and a wake reads at once (FBR-07); two reads never run at once (FBR-08); a link outside the api root is not followed and every call goes under the api root (FBR-09); the GraphQL answer is mapped and a malformed answer is a failure of kind answer (FBR-10); the issues of live claims and of the Closes lines are asked in the query (FBR-11); the merge keeps the newer comment and drops the old (FBR-12); a failure after a good step keeps all the old data (FBR-13); a 403 is a limit only with retry-after or with no remaining requests and retry-after wins over the reset, any other 403 is an http failure (FBR-15); a GraphQL answer with data and an error on an issue alias is a success with that issue unknown, and a GraphQL error of type RATE_LIMITED is a limit failure (FBR-16); the query asks the issues of every worker row and the total of open pulls (FBR-17); an issue url that does not end in a positive integer fails the read as an answer (FBR-18); every request sets redirect to error (FBR-19); the comment pages stop at the cap with no failure (FBR-20); the first read asks the issue of a Closes line of a pull with no closing issue in one more GraphQL call, asks nothing more when the issue is asked already, and fails the read when that call fails (FBR-21); with the own api root every call and every next link is under that root (FBR-22); a 502 that the own server marks is a network failure that keeps the data and a 502 with no mark is an http failure (FBR-23)', () => {
  it('[FBR-01] the first read sends the paged repository comments with since of 24 hours, the sweep log comments with since of 7 days and one GraphQL call, each with no Authorization header, and keeps all the answers in the memory (valid)', async () => {
    const link = `<${API}/repositories/1/issues/comments?page=2>; rel="next", <${API}/repositories/1/issues/comments?page=5>; rel="last"`;
    const { fetch, calls } = fakeFetch(
      routed({
        repo: (_call, index) =>
          index === 0
            ? json([restOf(C1), restOf(C2)], { ...limits(), ETag: 'W/"abc"', Link: link })
            : json([restOf(C3)]),
        sweep: () => json([restOf(START)]),
        graphql: () =>
          json(
            gql({
              pulls: [gqlPull(3610)],
              sweepLog: 3050,
              issues: [{ number: 385, title: 'title of #385', labels: ['stage:red'] }],
              waiting: 4,
            }),
          ),
      }),
    );
    const memory = await readOnce(depsOf(fetch), EMPTY_MEMORY);
    expect(calls.map((call) => kindOf(call.url))).toStrictEqual([
      'repo',
      'repo',
      'graphql',
      'sweep',
    ]);
    expect(partsOf(urlAt(calls, 0))).toStrictEqual({
      path: `${API}/repos/better-effect/effect/issues/comments`,
      params: {
        sort: 'updated',
        direction: 'asc',
        since: new Date(NOW - DAY_MS).toISOString(),
        per_page: '100',
      },
    });
    expect(calls.at(1)?.url).toBe(`${API}/repositories/1/issues/comments?page=2`);
    expect(partsOf(urlAt(calls, 3))).toStrictEqual({
      path: `${API}/repos/better-effect/effect/issues/3050/comments`,
      params: { since: new Date(NOW - WEEK_MS).toISOString(), per_page: '100' },
    });
    expect(calls.at(2)?.url).toBe(`${API}/graphql`);
    expect(calls.at(2)?.init.method).toBe('POST');
    expect(bodyOf(calls.at(2)).variables).toStrictEqual({
      owner: 'better-effect',
      name: 'effect',
      search: 'repo:better-effect/effect is:issue is:open label:"wait:owner"',
    });
    const query = queryOf(calls.at(2));
    expect(query).toContain('closingIssuesReferences');
    expect(query).toContain('statusCheckRollup');
    expect(query).toContain('kind:sweep-log');
    expect(query).toContain('i385: issue(number: 385)');
    expectRequestShape(calls);
    expect(memory).toStrictEqual({
      comments: [START, C1, C2, C3],
      pulls: [expectedPull(3610)],
      issues: [{ number: 385, title: 'title of #385', labels: ['stage:red'] }],
      sweepLog: 3050,
      questionsWaiting: 4,
      pullsTotal: 1,
      etag: { url: calls.at(0)?.url, etag: 'W/"abc"' },
      lastFullAt: NOW,
      status: {
        lastOkAt: NOW,
        failure: undefined,
        limit: { remaining: 4711, limit: 5000, resetAt: RESET_MS },
        nextAt: NOW + POLL_MS,
      },
    });
  });

  it('[FBR-02] a delta read sends since with the newest update that the board holds and one GraphQL call and no sweep log read, sends If-None-Match only for the same url, and a 304 keeps the data, reads the GraphQL call again and is LIVE (valid)', async () => {
    const first = fakeFetch(
      routed({
        repo: () => json([restOf(C2), restOf(C3)], { ...limits(), ETag: 'W/"e2"' }),
        graphql: () => json(gql({ pulls: [gqlPull(1)], sweepLog: 3050, waiting: 5 })),
      }),
    );
    const afterNew = await readOnce(depsOf(first.fetch), held());
    expect(first.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql']);
    expect(partsOf(urlAt(first.calls, 0))).toStrictEqual({
      path: `${API}/repos/better-effect/effect/issues/comments`,
      params: { sort: 'updated', direction: 'asc', since: C2.updatedAt, per_page: '100' },
    });
    expect(headerOf(first.calls.at(0), 'If-None-Match')).toBeUndefined();
    expect(afterNew.comments).toStrictEqual([C1, C2, C3]);
    expect(afterNew.questionsWaiting).toBe(5);
    expect(afterNew.lastFullAt).toBe(NOW - POLL_MS);
    expect(afterNew.etag).toStrictEqual({ url: first.calls.at(0)?.url, etag: 'W/"e2"' });
    expect(afterNew.status.lastOkAt).toBe(NOW);
    const second = fakeFetch(
      routed({
        repo: () => json([restOf(C3)], { ...limits(), ETag: 'W/"e3"' }),
        graphql: () => json(gql({ pulls: [gqlPull(1)], sweepLog: 3050 })),
      }),
    );
    const sameNewest = await readOnce(depsOf(second.fetch, NOW + POLL_MS), afterNew);
    expect(partsOf(urlAt(second.calls, 0)).params['since']).toBe(C3.updatedAt);
    expect(headerOf(second.calls.at(0), 'If-None-Match')).toBeUndefined();
    expect(sameNewest.etag).toStrictEqual({ url: second.calls.at(0)?.url, etag: 'W/"e3"' });
    const third = fakeFetch(
      routed({
        repo: () => empty(304),
        graphql: () => json(gql({ pulls: [gqlPull(2)], sweepLog: 3050 })),
      }),
    );
    const notModified = await readOnce(depsOf(third.fetch, NOW + 2 * POLL_MS), sameNewest);
    expect(third.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql']);
    expect(headerOf(third.calls.at(0), 'If-None-Match')).toBe('W/"e3"');
    expect(notModified.comments).toStrictEqual([C1, C2, C3]);
    expect(notModified.pulls).toStrictEqual([expectedPull(2)]);
    expect(notModified.status.failure).toBeUndefined();
    expect(notModified.status.lastOkAt).toBe(NOW + 2 * POLL_MS);
    expect(boardStatus(notModified.status, NOW + 2 * POLL_MS)).toBe('LIVE');
  });

  it('[FBR-03] the read kind is full when nothing was read yet or 10 minutes passed since the last full read, a full read replaces the comment list so a deleted comment is gone, and a delta read keeps it (valid and exceptional)', async () => {
    expect(readKindOf(EMPTY_MEMORY, NOW)).toBe('full');
    expect(readKindOf(held({ lastFullAt: NOW - FULL_READ_MS + 1 }), NOW)).toBe('delta');
    expect(readKindOf(held({ lastFullAt: NOW - FULL_READ_MS }), NOW)).toBe('full');
    const deleted = make(5, 384, 'a comment that someone deletes', '2026-12-21T17:00:00Z');
    const memory = held({ comments: [deleted, C1, C2], lastFullAt: NOW - FULL_READ_MS });
    const full = fakeFetch(routed({ repo: () => json([restOf(C1), restOf(C2)]) }));
    const afterFull = await readOnce(depsOf(full.fetch), memory);
    expect(full.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql', 'sweep']);
    expect(partsOf(urlAt(full.calls, 0)).params['since']).toBe(
      new Date(NOW - DAY_MS).toISOString(),
    );
    expect(afterFull.comments.map((item) => item.id)).toStrictEqual([1, 2]);
    expect(afterFull.lastFullAt).toBe(NOW);
    const delta = fakeFetch(routed({ repo: () => json([restOf(C2)]) }));
    const afterDelta = await readOnce(
      depsOf(delta.fetch),
      held({ comments: [deleted, C1, C2], lastFullAt: NOW - FULL_READ_MS + 1 }),
    );
    expect(afterDelta.comments.map((item) => item.id)).toStrictEqual([5, 1, 2]);
  });

  it('[FBR-04] a 401 keeps the data and sets the failure token, and the status is LIVE up to 90 seconds after the last good read, STALE after it, and ERROR when no read ever worked (invalid and exceptional)', async () => {
    const memory = held();
    const { fetch } = fakeFetch(
      routed({ repo: () => json({ message: 'Bad credentials' }, limits(), 401) }),
    );
    const failed = await readOnce(depsOf(fetch, NOW + POLL_MS), memory);
    expect(failed.comments).toStrictEqual(memory.comments);
    expect(failed.pulls).toStrictEqual(memory.pulls);
    expect(failureOf(failed)).toStrictEqual({ kind: 'token' });
    expect(failed.status.lastOkAt).toBe(NOW);
    expect(failed.status.limit).toStrictEqual({ remaining: 4711, limit: 5000, resetAt: RESET_MS });
    expect(failed.status.nextAt).toBe(NOW + 2 * POLL_MS);
    expect(boardStatus(failed.status, NOW + POLL_MS)).toBe('LIVE');
    expect(boardStatus(failed.status, NOW + STALE_MS)).toBe('LIVE');
    expect(boardStatus(failed.status, NOW + STALE_MS + 1)).toBe('STALE');
    expect(boardStatus(EMPTY_MEMORY.status, NOW)).toBe('ERROR');
    const first = await readOnce(depsOf(fetch), EMPTY_MEMORY);
    expect(failureOf(first)).toStrictEqual({ kind: 'token' });
    expect(boardStatus(first.status, NOW)).toBe('ERROR');
    expect(boardStatus({ ...memory.status, lastOkAt: NOW - 10 * STALE_MS }, NOW)).toBe('LIVE');
  });

  it('[FBR-05] a 403 or 429 with x-ratelimit-remaining of 0 is a limit failure whose reset comes from x-ratelimit-reset, a retry-after gives the reset first, else it is unknown, the next read waits until the reset but never less than 30 seconds, and any other bad status is an http failure (invalid and exceptional)', async () => {
    const run = async (response: Response): Promise<ReaderMemory> => {
      const { fetch } = fakeFetch(routed({ repo: () => response }));
      return readOnce(depsOf(fetch), held());
    };
    const reset = NOW + 300_000;
    const byReset = await run(
      json(
        { message: 'rate limit' },
        {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-limit': '5000',
          'x-ratelimit-reset': String(reset / SECOND_MS),
        },
        403,
      ),
    );
    expect(failureOf(byReset)).toStrictEqual({ kind: 'limit', status: 403, resetAt: reset });
    expect(delayAfter(byReset, NOW)).toBe(300_000);
    expect(byReset.status.nextAt).toBe(reset);
    expect(byReset.comments).toStrictEqual([C1, C2]);
    const soon = await run(
      json(
        {},
        { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String((NOW + 10_000) / SECOND_MS) },
        403,
      ),
    );
    expect(failureOf(soon)).toStrictEqual({ kind: 'limit', status: 403, resetAt: NOW + 10_000 });
    expect(delayAfter(soon, NOW)).toBe(POLL_MS);
    const byRetry = await run(json({}, { 'retry-after': '120' }, 429));
    expect(failureOf(byRetry)).toStrictEqual({
      kind: 'limit',
      status: 429,
      resetAt: NOW + 120_000,
    });
    expect(delayAfter(byRetry, NOW)).toBe(120_000);
    const unknown = await run(json({}, {}, 429));
    expect(failureOf(unknown)).toStrictEqual({ kind: 'limit', status: 429, resetAt: undefined });
    expect(unknown.status.limit).toBeUndefined();
    expect(delayAfter(unknown, NOW)).toBe(POLL_MS);
    expect(failureOf(await run(json({}, limits(), 500)))).toStrictEqual({
      kind: 'http',
      status: 500,
    });
    expect(failureOf(await run(json({}, limits(), 404)))).toStrictEqual({
      kind: 'http',
      status: 404,
    });
    expect(delayAfter(held(), NOW)).toBe(POLL_MS);
  });

  it('[FBR-06] a rejected fetch is a network failure with its message, for the first call and for a later call, and the read never rejects and keeps the data (invalid and exceptional)', async () => {
    const down = fakeFetch(() => new Error('connect ECONNRESET'));
    const first = await readOnce(depsOf(down.fetch), held());
    expect(failureOf(first)).toStrictEqual({ kind: 'network', message: 'connect ECONNRESET' });
    expect(first.comments).toStrictEqual([C1, C2]);
    expect(first.status.lastOkAt).toBe(NOW);
    expect(down.calls).toHaveLength(1);
    const later = fakeFetch(
      routed({
        repo: () => json([restOf(C3)]),
        graphql: () => new Error('socket hang up'),
      }),
    );
    const second = await readOnce(depsOf(later.fetch), held());
    expect(failureOf(second)).toStrictEqual({ kind: 'network', message: 'socket hang up' });
    expect(second.comments).toStrictEqual([C1, C2]);
  });

  it('[FBR-07] with a hidden tab the loop sends no read and waits 30 seconds, and when the wait ends with a visible tab it reads at once, publishes and waits again (valid and exceptional)', async () => {
    const run = async (
      visibleAfterWait: boolean,
      iterations: number,
    ): Promise<readonly string[]> => {
      const log: string[] = [];
      let visible = false;
      let left = iterations;
      const { fetch } = fakeFetch(routed());
      const deps: PollDeps = {
        fetch: async (url, init) => {
          log.push(`fetch ${kindOf(url)}`);
          return fetch(url, init);
        },
        now: () => NOW,
        wait: async (ms) => {
          log.push(`wait ${String(ms)}`);
          visible = visibleAfterWait;
          await Promise.resolve();
        },
        visible: () => visible,
        running: () => {
          if (left === 0) return false;
          left -= 1;
          return true;
        },
        publish: () => {
          log.push('publish');
        },
        apiRoot: API,
        store: NO_STORE,
      };
      await runPolling(deps);
      return log;
    };
    expect(await run(false, 2)).toStrictEqual(['wait 30000', 'wait 30000']);
    expect(await run(true, 0)).toStrictEqual([]);
    expect(await run(true, 3)).toStrictEqual([
      'wait 30000',
      'fetch repo',
      'fetch graphql',
      'fetch sweep',
      'publish',
      'wait 30000',
      'fetch repo',
      'fetch graphql',
      'publish',
      'wait 30000',
    ]);
  });

  it('[FBR-14] the loop gives the api root to each read, publishes the memory of each read and waits the delay of the memory, which is until the reset after a limit failure (valid and exceptional)', async () => {
    const published: ReaderMemory[] = [];
    const waits: number[] = [];
    let left = 2;
    const reset = NOW + 300_000;
    const { fetch, calls } = fakeFetch(
      routed({
        repo: (_call, index) =>
          index === 0
            ? json([restOf(C1)])
            : json(
                {},
                { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset / SECOND_MS) },
                403,
              ),
      }),
    );
    await runPolling({
      fetch,
      now: () => NOW,
      wait: async (ms) => {
        waits.push(ms);
        await Promise.resolve();
      },
      visible: () => true,
      running: () => {
        if (left === 0) return false;
        left -= 1;
        return true;
      },
      publish: (memory) => {
        published.push(memory);
      },
      apiRoot: API,
      store: NO_STORE,
    });
    expect(calls.every((call) => call.url.startsWith(`${API}/`))).toBe(true);
    expect(calls.every((call) => headerOf(call, 'Authorization') === undefined)).toBe(true);
    expect(published).toHaveLength(2);
    expect(published.at(0)?.comments).toStrictEqual([C1]);
    expect(published.at(0)?.status.lastOkAt).toBe(NOW);
    expect(published.at(1)?.status.failure).toStrictEqual({
      kind: 'limit',
      status: 403,
      resetAt: reset,
    });
    expect(waits).toStrictEqual([POLL_MS, 300_000]);
  });

  it('[FBR-08] reads never overlap: with a slow fetch there is never more than one call in flight, also across the loop (valid)', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    let left = 3;
    const handler = routed();
    const fetch: FetchLike = async (url, init) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
      const answer = handler({ url, init });
      return settle(answer);
    };
    let published = 0;
    await runPolling({
      fetch,
      now: () => NOW,
      wait: async () => {
        await Promise.resolve();
      },
      visible: () => true,
      running: () => {
        if (left === 0) return false;
        left -= 1;
        return true;
      },
      publish: () => {
        published += 1;
      },
      apiRoot: API,
      store: NO_STORE,
    });
    expect(maxInFlight).toBe(1);
    expect(published).toBe(3);
  });

  it('[FBR-09] a next link to another host, to a host that only starts with api.github.com, or to http is not followed and fails the read with the kind answer, with the own api root a next link outside /api, to /apix or to GitHub is not followed either, and every call goes under the api root (invalid and exceptional)', async () => {
    const nexts = [
      'https://evil.example/steal?page=2',
      'https://api.github.com.evil.example/page2',
      'http://api.github.com/page2',
    ];
    for (const next of nexts) {
      const { fetch, calls } = fakeFetch(
        routed({
          repo: () => json([restOf(C3)], { ...limits(), Link: `<${next}>; rel="next"` }),
        }),
      );
      const memory = await readOnce(depsOf(fetch), held());
      expect(failureOf(memory)?.kind).toBe('answer');
      expect(memory.comments).toStrictEqual([C1, C2]);
      expect(calls.map((call) => call.url).some((url) => url === next)).toBe(false);
      expect(calls.every((call) => new URL(call.url).origin === API)).toBe(true);
    }
    const own = ['http://127.0.0.1:4180/other/page2', `${OWN}x/page2`, `${API}/repos/x`, OWN];
    for (const next of own) {
      const { fetch, calls } = fakeFetch(
        routed({
          repo: () => json([restOf(C3)], { ...limits(), Link: `<${next}>; rel="next"` }),
        }),
      );
      const memory = await readOnce({ ...depsOf(fetch), apiRoot: OWN }, held());
      expect(failureOf(memory)?.kind).toBe('answer');
      expect(calls.map((call) => call.url).includes(next)).toBe(false);
      expect(calls.every((call) => call.url.startsWith(`${OWN}/`))).toBe(true);
    }
    const ok = fakeFetch(routed());
    await readOnce(depsOf(ok.fetch), EMPTY_MEMORY);
    for (const call of ok.calls) {
      expect(call.url.startsWith(`${API}/`)).toBe(true);
    }
  });

  it('[FBR-10] the GraphQL answer is mapped to pulls with check states, review verdict, ghost author and the sweep log number, the REST answer gives the issue from the issue url and ghost for a missing user, and an answer with errors, no data, a list that is not a list, a bad item or bad JSON is a failure of kind answer (valid, invalid and exceptional)', async () => {
    const contexts: readonly unknown[] = [
      { __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { __typename: 'CheckRun', name: 'lint', status: 'IN_PROGRESS', conclusion: null },
      { __typename: 'CheckRun', name: 'neutral', status: 'COMPLETED', conclusion: 'NEUTRAL' },
      { __typename: 'CheckRun', name: 'skipped', status: 'COMPLETED', conclusion: 'SKIPPED' },
      { __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' },
      { __typename: 'CheckRun', name: 'cancelled', status: 'COMPLETED', conclusion: 'CANCELLED' },
      { __typename: 'CheckRun', name: 'queued', status: 'QUEUED', conclusion: null },
      { __typename: 'StatusContext', context: 'ci/pending', state: 'PENDING', description: null },
      { __typename: 'StatusContext', context: 'ci/expected', state: 'EXPECTED', description: null },
      { __typename: 'StatusContext', context: 'ci/error', state: 'ERROR', description: null },
      { __typename: 'StatusContext', context: 'ci/ok', state: 'SUCCESS', description: null },
      {
        __typename: 'StatusContext',
        context: 'review/verdict',
        state: 'SUCCESS',
        description: 'APPROVED round 1 by grok-4.7',
      },
    ];
    const noChecks = { ...gqlPull(3611), author: null, isDraft: true, commits: { nodes: [] } };
    const nullRollup = {
      ...gqlPull(3612),
      commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
    };
    const ghost = { ...restOf(C1), user: null };
    const { fetch } = fakeFetch(
      routed({
        repo: () => json([ghost]),
        graphql: () =>
          json(gql({ pulls: [gqlPull(3610, contexts), noChecks, nullRollup], sweepLog: 4000 })),
      }),
    );
    const memory = await readOnce(depsOf(fetch), EMPTY_MEMORY);
    expect(memory.pulls).toStrictEqual([
      {
        ...expectedPull(3610),
        checks: [
          { name: 'build', state: 'passed' },
          { name: 'lint', state: 'running' },
          { name: 'neutral', state: 'passed' },
          { name: 'skipped', state: 'passed' },
          { name: 'test', state: 'failed' },
          { name: 'cancelled', state: 'failed' },
          { name: 'queued', state: 'running' },
          { name: 'ci/pending', state: 'running' },
          { name: 'ci/expected', state: 'running' },
          { name: 'ci/error', state: 'failed' },
          { name: 'ci/ok', state: 'passed' },
          { name: 'review/verdict', state: 'passed' },
        ],
        verdict: 'APPROVED round 1 by grok-4.7',
      },
      { ...expectedPull(3611), author: 'ghost', draft: true, checks: [] },
      { ...expectedPull(3612), checks: [] },
    ]);
    expect(memory.sweepLog).toBe(4000);
    expect(memory.questionsWaiting).toBeUndefined();
    expect(memory.comments.map((item) => item.author)).toContain('ghost');
    const failures = [
      routed({
        graphql: () => json({ errors: [{ message: 'Could not resolve to a Repository' }] }),
      }),
      routed({ graphql: () => json({ data: null }) }),
      routed({ graphql: () => json({ data: { repository: null } }) }),
      routed({ repo: () => json({ message: 'oops' }) }),
      routed({ repo: () => json([{ ...restOf(C1), id: 'one' }]) }),
      routed({ repo: () => new Response('not json', { status: 200 }) }),
    ];
    for (const handler of failures) {
      const failed = await readOnce(depsOf(fakeFetch(handler).fetch), held());
      expect(failureOf(failed)?.kind).toBe('answer');
      expect(failed.comments).toStrictEqual([C1, C2]);
    }
    const errors = await readOnce(depsOf(fakeFetch(failures[0] ?? routed()).fetch), held());
    expect(failureOf(errors)).toStrictEqual({
      kind: 'answer',
      message: 'Could not resolve to a Repository',
    });
    const none = await readOnce(depsOf(fakeFetch(routed()).fetch), EMPTY_MEMORY);
    expect(none.sweepLog).toBe(3050);
  });

  it('[FBR-11] the GraphQL query asks one issue alias for each issue with a live claim and for each Closes line of a held pull with no closing issue, and the answer fills the issue facts (valid and exceptional)', async () => {
    const withClosing = expectedPull(1);
    const fallback: PullFacts = { ...expectedPull(2), closing: [], body: 'Closes #1175\n\ntext' };
    const memory = held({ pulls: [withClosing, fallback] });
    const { fetch, calls } = fakeFetch(
      routed({
        repo: () => json([restOf(C2)]),
        graphql: () =>
          json(
            gql({
              pulls: [gqlPull(1)],
              sweepLog: 3050,
              issues: [
                { number: 385, title: 'title of #385', labels: ['stage:red'] },
                { number: 1175, title: 'title of #1175', labels: ['stage:code-review'] },
              ],
            }),
          ),
      }),
    );
    const next = await readOnce(depsOf(fetch), memory);
    const query = queryOf(calls.at(1));
    expect(query).toContain('i385: issue(number: 385)');
    expect(query).toContain('i1175: issue(number: 1175)');
    expect(query).not.toContain('i3024: issue');
    expect(next.issues).toStrictEqual([
      { number: 385, title: 'title of #385', labels: ['stage:red'] },
      { number: 1175, title: 'title of #1175', labels: ['stage:code-review'] },
    ]);
  });

  it('[FBR-12] the merge keeps the newer update of a comment by id, keeps the held comment when the fresh one is older, drops a comment older than 24 hours, keeps a sweep log comment up to 7 days, and sorts by update time and id (valid and exceptional)', () => {
    const at = (offset: number): string => new Date(NOW - offset).toISOString();
    const held1 = make(1, 384, 'old text', at(3_600_000));
    const fresh1 = make(1, 384, 'new text', at(1_800_000));
    const held2 = make(2, 385, 'held newer', at(600_000));
    const fresh2 = make(2, 385, 'fresh older', at(1_200_000));
    const stale = make(3, 386, 'stale', at(DAY_MS + 1_000));
    const sweepKept = make(4, 3050, 'sweep three days', at(3 * DAY_MS));
    const sweepDropped = make(5, 3050, 'sweep eight days', at(8 * DAY_MS));
    const otherOld = make(6, 3051, 'not the sweep log', at(3 * DAY_MS));
    const edge = make(7, 387, 'exactly one day', at(DAY_MS));
    const tieA = make(9, 388, 'same time, higher id', at(1_000));
    const tieB = make(8, 388, 'same time, lower id', at(1_000));
    expect(
      mergeComments(
        [held1, held2, stale, otherOld],
        [fresh1, fresh2, sweepKept, sweepDropped, edge, tieA, tieB],
        3050,
        NOW,
      ),
    ).toStrictEqual([sweepKept, edge, fresh1, held2, tieB, tieA]);
    expect(mergeComments([], [], 3050, NOW)).toStrictEqual([]);
  });

  it('[FBR-13] when a step fails after a good step the new comments, the etag and the pulls of that read are not kept and only the failure changes (invalid)', async () => {
    const memory = held();
    const { fetch } = fakeFetch(
      routed({
        repo: () => json([restOf(C3)], { ...limits(), ETag: 'W/"new"' }),
        graphql: () => json({ message: 'Bad credentials' }, limits(), 401),
      }),
    );
    const failed = await readOnce(depsOf(fetch), memory);
    expect(failed).toStrictEqual({
      ...memory,
      status: {
        lastOkAt: NOW,
        failure: { kind: 'token' },
        limit: { remaining: 4711, limit: 5000, resetAt: RESET_MS },
        nextAt: NOW + POLL_MS,
      },
    });
  });

  it('[FBR-15] retry-after gives the reset first, x-ratelimit-reset only counts when x-ratelimit-remaining is 0, a 403 with neither is an http failure with its status and the normal 30 seconds, and a 429 with neither is a limit with no known reset (invalid and exceptional)', async () => {
    const run = async (response: Response): Promise<ReaderMemory> =>
      readOnce(depsOf(fakeFetch(routed({ repo: () => response })).fetch), held());
    const reset = String((NOW + 3_000_000) / SECOND_MS);
    const secondary = await run(
      json(
        {},
        { 'retry-after': '60', 'x-ratelimit-remaining': '4000', 'x-ratelimit-reset': reset },
        403,
      ),
    );
    expect(failureOf(secondary)).toStrictEqual({
      kind: 'limit',
      status: 403,
      resetAt: NOW + 60_000,
    });
    expect(delayAfter(secondary, NOW)).toBe(60_000);
    const both = await run(
      json(
        {},
        { 'retry-after': '90', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset },
        429,
      ),
    );
    expect(failureOf(both)).toStrictEqual({ kind: 'limit', status: 429, resetAt: NOW + 90_000 });
    const access = await run(
      json({}, { 'x-ratelimit-remaining': '4990', 'x-ratelimit-reset': reset }, 403),
    );
    expect(failureOf(access)).toStrictEqual({ kind: 'http', status: 403 });
    expect(delayAfter(access, NOW)).toBe(POLL_MS);
    expect(access.comments).toStrictEqual([C1, C2]);
    expect(failureOf(await run(json({}, {}, 403)))).toStrictEqual({ kind: 'http', status: 403 });
    const spent = await run(
      json({}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }, 403),
    );
    expect(failureOf(spent)).toStrictEqual({
      kind: 'limit',
      status: 403,
      resetAt: NOW + 3_000_000,
    });
    const quick = await run(
      json({}, { 'x-ratelimit-remaining': '12', 'x-ratelimit-reset': reset }, 429),
    );
    expect(failureOf(quick)).toStrictEqual({ kind: 'limit', status: 429, resetAt: undefined });
    expect(delayAfter(quick, NOW)).toBe(POLL_MS);
  });

  it('[FBR-16] a GraphQL answer with data and an error whose path is an issue alias is a success with that issue unknown, an error with another path still fails the read as an answer, and an error of type RATE_LIMITED is a limit failure with the reset of the headers (valid, invalid and exceptional)', async () => {
    const fallback: PullFacts = { ...expectedPull(2), closing: [], body: 'Closes #3574' };
    const missing = {
      type: 'NOT_FOUND',
      path: ['repository', 'i3574'],
      message: 'Could not resolve to an Issue with the number of 3574.',
    };
    const asked = async (errors: readonly unknown[], headers = limits()): Promise<ReaderMemory> =>
      readOnce(
        depsOf(
          fakeFetch(
            routed({
              graphql: () => json(gql({ pulls: [gqlPull(2)], sweepLog: 3050, errors }), headers),
            }),
          ).fetch,
        ),
        held({ pulls: [fallback] }),
      );
    const unknown = await asked([missing]);
    expect(failureOf(unknown)).toBeUndefined();
    expect(unknown.status.lastOkAt).toBe(NOW);
    expect(unknown.pulls).toStrictEqual([expectedPull(2)]);
    expect(unknown.issues).toStrictEqual([]);
    const other = await asked([
      missing,
      { type: 'INTERNAL', path: ['repository', 'sweepLog'], message: 'boom' },
    ]);
    expect(failureOf(other)).toStrictEqual({ kind: 'answer', message: 'boom' });
    const rootless = await asked([{ type: 'INTERNAL', message: 'no path' }]);
    expect(failureOf(rootless)).toStrictEqual({ kind: 'answer', message: 'no path' });
    const reset = NOW + 600_000;
    const limited = await asked([{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }], {
      'x-ratelimit-remaining': '0',
      'x-ratelimit-limit': '5000',
      'x-ratelimit-reset': String(reset / SECOND_MS),
    });
    expect(failureOf(limited)).toStrictEqual({ kind: 'limit', status: 200, resetAt: reset });
    expect(delayAfter(limited, NOW)).toBe(600_000);
    expect(limited.pulls).toStrictEqual([fallback]);
    const retried = await asked([{ type: 'RATE_LIMITED', message: 'slow down' }], {
      'retry-after': '45',
    });
    expect(failureOf(retried)).toStrictEqual({ kind: 'limit', status: 200, resetAt: NOW + 45_000 });
  });

  it('[FBR-17] the GraphQL query asks one issue alias for the issue of the newest marker and of the newest TRACE of every worker, also for an expired claim and for an idle worker, and reads the total count of the open pulls into the memory, and an answer with no total gives the number of the listed pulls, so that the total is unknown only before the first read (valid and exceptional)', async () => {
    const expired = {
      ...make(
        21,
        500,
        'CLAIM stage=red worker=vl-luna-1 model=gpt-6-luna lease-until=2026-12-21T17:00:00Z step=in-red head=none run=vl-luna-1@20261221T160000Z',
        '2026-12-21T17:30:00Z',
      ),
    };
    const idleTrace = make(
      22,
      600,
      'TRACE worker=vl-luna-2 model=gpt-6-luna run=vl-luna-2@20261221T130000Z outcome=completed off-path=0 tokens=1 cost=0\nread: ',
      '2026-12-21T14:00:00Z',
    );
    const idleRelease = make(
      23,
      601,
      'RELEASED stage=red worker=vl-luna-2 lease-until=none reason=handoff run=none',
      '2026-12-21T14:39:00Z',
    );
    const { fetch, calls } = fakeFetch(
      routed({
        repo: () => json([restOf(expired), restOf(idleTrace), restOf(idleRelease)]),
        graphql: () =>
          json(
            gql({
              pulls: [gqlPull(1)],
              sweepLog: 3050,
              total: 130,
              issues: [
                { number: 500, title: 'title of #500', labels: ['stage:red'] },
                { number: 601, title: 'title of #601', labels: [] },
              ],
            }),
          ),
      }),
    );
    const next = await readOnce(depsOf(fetch), EMPTY_MEMORY);
    const query = queryOf(calls.at(1));
    expect(query).toContain('totalCount');
    for (const number of [500, 600, 601]) {
      expect(query).toContain(`i${String(number)}: issue(number: ${String(number)})`);
    }
    expect(next.issues.map((issue) => issue.number)).toStrictEqual([500, 601]);
    expect(next.pullsTotal).toBe(130);
    const noTotal = await readOnce(depsOf(fakeFetch(routed()).fetch), EMPTY_MEMORY);
    expect(noTotal.pullsTotal).toBe(noTotal.pulls.length);
  });

  it('[FBR-18] an issue url that is empty, ends in a slash, is zero, is negative, is no integer or has a sign or an exponent fails the read as an answer and keeps the data, while a positive integer is read (invalid and exceptional)', async () => {
    const base = `${API}/repos/better-effect/effect/issues`;
    for (const issueURL of [
      `${base}/`,
      base.replace('/issues', ''),
      `${base}/0`,
      `${base}/-1`,
      `${base}/abc`,
      `${base}/1e3`,
      `${base}/+5`,
      `${base}/12.5`,
      '',
    ]) {
      const bad = { ...restOf(C1), issue_url: issueURL };
      const failed = await readOnce(
        depsOf(fakeFetch(routed({ repo: () => json([bad]) })).fetch),
        held(),
      );
      expect(failureOf(failed)).toStrictEqual({
        kind: 'answer',
        message: 'the answer is no list of comments',
      });
      expect(failed.comments).toStrictEqual([C1, C2]);
    }
    const good = await readOnce(
      depsOf(fakeFetch(routed({ repo: () => json([restOf(C3)]) })).fetch),
      held(),
    );
    expect(failureOf(good)).toBeUndefined();
    expect(good.comments.map((item) => item.issue)).toContain(384);
  });

  it('[FBR-19] every request of a read, for the comments, the sweep log and GraphQL, sets redirect to error (valid)', async () => {
    const { fetch, calls } = fakeFetch(routed());
    await readOnce(depsOf(fetch), EMPTY_MEMORY);
    expect(calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql', 'sweep']);
    expect(calls.map((call) => call.init.redirect)).toStrictEqual(['error', 'error', 'error']);
  });

  it('[FBR-20] the comment pages stop at 50 pages, the read is a success, and the comments of the 50 pages are kept while the next link of the last page is not followed (exceptional)', async () => {
    const link = `<${API}/repos/better-effect/effect/issues/comments?page=next>; rel="next"`;
    const { fetch, calls } = fakeFetch(
      routed({
        repo: (_call, index) =>
          json([restOf(make(500 + index, 384, 'page text', '2026-12-21T18:40:00Z'))], {
            ...limits(),
            link,
          }),
      }),
    );
    const next = await readOnce(depsOf(fetch), EMPTY_MEMORY);
    expect(calls.filter((call) => kindOf(call.url) === 'repo')).toHaveLength(MAX_PAGES);
    expect(failureOf(next)).toBeUndefined();
    expect(next.comments.filter((item) => item.issue === 384)).toHaveLength(MAX_PAGES);
  });

  it('[FBR-21] the first read asks the issue of a Closes line of a pull with no closing issue in a second GraphQL call with the issue alias only, and the issue gives the stage of the row, an issue that is asked already gives no second call, a delta read gives none either, and a failing second call fails the read as an http failure and keeps the old data (valid and exceptional)', async () => {
    const closesOnly = {
      ...gqlPull(2),
      closing: [],
      closingIssuesReferences: { nodes: [] },
      body: 'Closes #1175',
    };
    const issue = { number: 1175, title: 'title of #1175', labels: ['stage:code-review'] };
    const alias = {
      data: {
        repository: {
          i1175: {
            number: 1175,
            title: 'title of #1175',
            labels: { nodes: [{ name: 'stage:code-review' }] },
          },
        },
      },
    };
    const first = fakeFetch(
      routed({
        graphql: (_call, index) =>
          index === 0
            ? json(gql({ pulls: [closesOnly], sweepLog: 3050, waiting: 4 }))
            : json(alias),
      }),
    );
    const next = await readOnce(depsOf(first.fetch), EMPTY_MEMORY);
    expect(first.calls.map((call) => kindOf(call.url))).toStrictEqual([
      'repo',
      'graphql',
      'graphql',
      'sweep',
    ]);
    const follow = first.calls.at(2);
    expect(queryOf(follow)).toContain('i1175: issue(number: 1175)');
    expect(queryOf(follow)).not.toContain('pullRequests');
    expect(bodyOf(follow).variables).toStrictEqual({ owner: 'better-effect', name: 'effect' });
    expect(follow?.init.method).toBe('POST');
    expect(failureOf(next)).toBeUndefined();
    expect(next.issues).toStrictEqual([issue]);
    expect(next.questionsWaiting).toBe(4);
    expect(next.pulls.map((pull) => pull.number)).toStrictEqual([2]);
    const state = factoryBoardState({
      comments: next.comments,
      pulls: next.pulls,
      issues: next.issues,
      sweepLog: next.sweepLog,
      questionsWaiting: next.questionsWaiting,
      now: NOW,
    });
    expect(state.pulls.at(0)?.stage).toBe('code-review');
    expect(state.pulls.at(0)?.issue).toBe(1175);
    const claim = make(31, 1175, CLAIM_BODY, '2026-12-21T18:50:00Z');
    const asked = fakeFetch(
      routed({
        repo: () => json([restOf(claim)]),
        graphql: () => json(gql({ pulls: [closesOnly], sweepLog: 3050, issues: [issue] })),
      }),
    );
    const known = await readOnce(depsOf(asked.fetch), EMPTY_MEMORY);
    expect(asked.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql', 'sweep']);
    expect(known.issues).toStrictEqual([issue]);
    const delta = fakeFetch(
      routed({
        graphql: () => json(gql({ pulls: [closesOnly], sweepLog: 3050, issues: [issue] })),
      }),
    );
    const remembered = await readOnce(
      depsOf(delta.fetch),
      held({ pulls: [{ ...expectedPull(2), closing: [], body: 'Closes #1175' }] }),
    );
    expect(delta.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql']);
    expect(remembered.issues).toStrictEqual([issue]);
    const broken = fakeFetch(
      routed({
        graphql: (_call, index) =>
          index === 0
            ? json(gql({ pulls: [closesOnly], sweepLog: 3050 }))
            : json({}, limits(), 500),
      }),
    );
    const memory = held({ pulls: [], comments: [C1, C2] });
    const failed = await readOnce(depsOf(broken.fetch), memory);
    expect(failureOf(failed)).toStrictEqual({ kind: 'http', status: 500 });
    expect(failed.comments).toStrictEqual([C1, C2]);
    expect(failed.pulls).toStrictEqual([]);
    expect(failed.issues).toStrictEqual([]);
    const twice = fakeFetch(
      routed({
        graphql: (_call, index) =>
          index === 0
            ? json(gql({ pulls: [closesOnly, { ...closesOnly, number: 3 }], sweepLog: 3050 }))
            : json(alias),
      }),
    );
    await readOnce(depsOf(twice.fetch), EMPTY_MEMORY);
    expect(twice.calls.filter((call) => kindOf(call.url) === 'graphql')).toHaveLength(2);
    expect(queryOf(twice.calls.at(2)).match(/i1175: issue/gu)).toHaveLength(1);
  });

  it('[FBR-22] with the own api root every call goes under that root, the GraphQL call goes to the graphql path under it, and a next link under that root is followed (valid)', async () => {
    const next = `${OWN}/repos/better-effect/effect/issues/comments?page=2`;
    const { fetch, calls } = fakeFetch(
      routed({
        repo: (_call, index) =>
          index === 0
            ? json([restOf(C1)], { ...limits(), Link: `<${next}>; rel="next"` })
            : json([restOf(C3)]),
      }),
    );
    const memory = await readOnce({ ...depsOf(fetch), apiRoot: OWN }, EMPTY_MEMORY);
    expect(failureOf(memory)).toBeUndefined();
    expect(calls.map((call) => kindOf(call.url))).toStrictEqual([
      'repo',
      'repo',
      'graphql',
      'sweep',
    ]);
    expect(calls.at(1)?.url).toBe(next);
    expect(calls.at(2)?.url).toBe(`${OWN}/graphql`);
    expect(calls.every((call) => call.url.startsWith(`${OWN}/`))).toBe(true);
    expect(partsOf(urlAt(calls, 0)).path).toBe(`${OWN}/repos/better-effect/effect/issues/comments`);
    expect(partsOf(urlAt(calls, 3)).path).toBe(
      `${OWN}/repos/better-effect/effect/issues/3050/comments`,
    );
    expectRequestShape(calls);
    expect(memory.comments.map((item) => item.id)).toStrictEqual([1, 3]);
  });

  it('[FBR-23] a 502 that the own server marks with x-factory-board unreachable is a network failure with a message, for the comments and for GraphQL, and the read keeps the data, while a 502 with no mark or another mark, which GitHub itself can send, is an http failure 502 (exceptional)', async () => {
    const memory = held();
    const comments = await readOnce(
      depsOf(fakeFetch(routed({ repo: () => json({}, marked(), 502) })).fetch),
      memory,
    );
    expect(failureOf(comments)).toStrictEqual({ kind: 'network', message: 'github not reachable' });
    expect(comments.comments).toStrictEqual([C1, C2]);
    const graph = await readOnce(
      depsOf(fakeFetch(routed({ graphql: () => json({}, marked(), 502) })).fetch),
      memory,
    );
    expect(failureOf(graph)).toStrictEqual({ kind: 'network', message: 'github not reachable' });
    expect(graph.pulls).toStrictEqual(memory.pulls);
    expect(
      failureOf(
        await readOnce(
          depsOf(fakeFetch(routed({ repo: () => json({}, limits(), 503) })).fetch),
          memory,
        ),
      ),
    ).toStrictEqual({ kind: 'http', status: 503 });
    for (const [name, headers] of [
      ['no mark', limits()],
      ['another mark', { ...limits(), 'x-factory-board': 'other' }],
    ] as const) {
      const bad = await readOnce(
        depsOf(fakeFetch(routed({ repo: () => json({}, headers, 502) })).fetch),
        memory,
      );
      expect(failureOf(bad), name).toStrictEqual({ kind: 'http', status: 502 });
      expect(bad.comments, name).toStrictEqual([C1, C2]);
    }
  });
});
