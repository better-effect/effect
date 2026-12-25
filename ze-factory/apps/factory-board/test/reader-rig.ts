import { isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { expect } from '@rstest/core';

import type {
  BoardComment,
  FetchInit,
  FetchLike,
  PullFacts,
  ReadDeps,
  ReadFailure,
  ReaderMemory,
} from '../src/index.ts';
import { POLL_MS } from '../src/config.ts';

export const NOW = Date.parse('2026-12-21T18:52:00Z');
export const SECOND_MS = 1000;
export const RESET_MS = NOW + 3_000_000;
export const WEEK_MS = 604_800_000;
export const API = 'https://api.github.com';
export const OWN = 'http://127.0.0.1:4180/api';
export const HEAD = '7bf2a9e2c588324a513bdacaaf0ddf9e795308e4';
export const CLAIM_BODY =
  'CLAIM stage=red worker=valorkin/mac/hd-worker-1 model=gpt-6-luna lease-until=2026-12-21T19:21:48Z step=in-red head=none run=valorkin/mac/hd-worker-1@20261221T173253Z';

export interface Call {
  readonly url: string;
  readonly init: FetchInit;
}

export type Handler = (call: Call) => Response | Error;
export type CallKind = 'repo' | 'sweep' | 'graphql';

export function kindOf(url: string): CallKind {
  const path = new URL(url).pathname;
  if (path.endsWith('/graphql')) return 'graphql';
  return path.endsWith('/issues/comments') ? 'repo' : 'sweep';
}

export async function settle(answer: Response | Error): Promise<Response> {
  return answer instanceof Error ? await Promise.reject(answer) : answer;
}

export function fakeFetch(handler: Handler): { readonly fetch: FetchLike; readonly calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    const call = { url, init };
    calls.push(call);
    return settle(handler(call));
  };
  return { fetch, calls };
}

export function limits(): Record<string, string> {
  return {
    'x-ratelimit-remaining': '4711',
    'x-ratelimit-limit': '5000',
    'x-ratelimit-reset': String(RESET_MS / SECOND_MS),
  };
}

export function json(
  body: unknown,
  headers: Readonly<Record<string, string>> = limits(),
  status = 200,
): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

export function empty(
  status: number,
  headers: Readonly<Record<string, string>> = limits(),
): Response {
  return new Response(null, { status, headers });
}

export function restOf(comment: BoardComment): Record<string, unknown> {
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

export function make(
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

export const C1 = make(1, 384, 'a first comment', '2026-12-21T18:40:00Z');
export const C2 = make(2, 385, CLAIM_BODY, '2026-12-21T18:50:00Z');
export const C3 = make(3, 384, 'a third comment', '2026-12-21T18:51:30Z');
export const START = make(
  9001,
  3050,
  'CONTRIBUTE START 2026-12-19T10:00:00Z start=valorkin/mac@20261219T100000Z login=valorkin machine=mac prefix=hd slots=hd-worker-1:codex:gpt-6-luna',
  '2026-12-19T10:00:00Z',
);

export function contextsOf(): readonly unknown[] {
  return [{ __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' }];
}

export function gqlPull(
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

export function expectedPull(number: number): PullFacts {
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

export interface GqlOptions {
  readonly pulls?: readonly unknown[];
  readonly sweepLog?: number;
  readonly issues?: readonly { number: number; title: string; labels: readonly string[] }[];
  readonly waiting?: number;
  readonly total?: number;
  readonly errors?: readonly unknown[];
}

export function gql(options: GqlOptions = {}): unknown {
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

export interface Routes {
  readonly repo?: (call: Call, index: number) => Response | Error;
  readonly sweep?: (call: Call, index: number) => Response | Error;
  readonly graphql?: (call: Call, index: number) => Response | Error;
}

export function routed(routes: Routes = {}): Handler {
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

export function marked(): Record<string, string> {
  return { ...limits(), 'x-factory-board': 'unreachable' };
}

export function depsOf(fetch: FetchLike, now: number = NOW): ReadDeps {
  return { fetch, now: () => now, apiRoot: API };
}

export function held(overrides: Partial<ReaderMemory> = {}): ReaderMemory {
  return {
    comments: [C1, C2],
    pulls: [expectedPull(1)],
    issues: [],
    sweepLog: 3050,
    questionsWaiting: 4,
    pullsTotal: undefined,
    etag: undefined,
    lastFullAt: NOW - POLL_MS,
    lastGraphAt: undefined,
    status: {
      lastOkAt: NOW,
      failure: undefined,
      limit: undefined,
      nextAt: NOW + POLL_MS,
      failures: 0,
    },
    ...overrides,
  };
}

export function partsOf(url: string): {
  readonly path: string;
  readonly params: Record<string, string>;
} {
  const parsed = new URL(url);
  return {
    path: `${parsed.origin}${parsed.pathname}`,
    params: Object.fromEntries(parsed.searchParams),
  };
}

export function headerOf(call: Call | undefined, name: string): string | undefined {
  return call?.init.headers[name];
}

export function bodyOf(call: Call | undefined): {
  readonly query: string | undefined;
  readonly variables: unknown;
} {
  const parsed: unknown = JSON.parse(call?.init.body ?? 'null');
  return {
    query: propertyOf(parsed, 'query', isString),
    variables: propertyOf(parsed, 'variables', isRecord),
  };
}

export function urlAt(calls: readonly Call[], index: number): string {
  return calls.at(index)?.url ?? '';
}

export function queryOf(call: Call | undefined): string {
  return bodyOf(call).query ?? '';
}

export function expectRequestShape(calls: readonly Call[]): void {
  for (const call of calls) {
    expect(headerOf(call, 'Authorization')).toBeUndefined();
    expect(headerOf(call, 'Accept')).toBe('application/vnd.github+json');
    expect(call.init.cache).toBe('no-store');
    expect(call.init.redirect).toBe('error');
    expect(call.init.method).toBe(kindOf(call.url) === 'graphql' ? 'POST' : 'GET');
  }
}

export function failureOf(memory: ReaderMemory): ReadFailure | undefined {
  return memory.status.failure;
}
