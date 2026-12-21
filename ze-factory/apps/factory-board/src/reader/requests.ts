import { errorMessage } from '@better-effect/kernel/guards';
import { SWEEP_LOG_WINDOW_MS } from '@better-effect/zf-model';
import { closedIssueOf } from '@better-effect/zf-process-rules';
import { BOARD_CONFIG, DAY_MS, MAX_PAGES, PAGE_SIZE } from '../config.ts';
import { heldIssues, slotIssues } from '../model/marked.ts';
import { given, newestFirst } from '../model/order.ts';
import type { BoardComment, PullFacts } from '../model/types.ts';
import { commentsOf, graphOf, mergeComments, rateLimited } from './answers.ts';
import type { GraphAnswer } from './answers.ts';
import { delayAfter, readKindOf } from './policy.ts';
import type {
  EtagMemory,
  RateLimit,
  ReadDeps,
  ReadFailure,
  ReaderMemory,
  ResponseLike,
} from './types.ts';

type Reply =
  | {
      readonly kind: 'ok';
      readonly status: number;
      readonly headers: ResponseLike['headers'];
      readonly body: unknown;
    }
  | ReadFailure;

type Page =
  | {
      readonly kind: 'ok';
      readonly comments: readonly BoardComment[];
      readonly next: string | undefined;
      readonly etag: string | undefined;
    }
  | ReadFailure;

interface Gathered {
  readonly kind: 'ok';
  readonly comments: readonly BoardComment[];
  readonly etag: EtagMemory | undefined;
  readonly graph: GraphAnswer;
  readonly sweepLog: number;
}

interface Wire {
  readonly send: (
    url: string,
    extra: { readonly headers?: Readonly<Record<string, string>>; readonly body?: string },
  ) => Promise<Reply>;
  readonly limit: () => RateLimit | undefined;
}

const MILLISECONDS = 1000;
const NO_PAGE: Page = Object.freeze({
  kind: 'ok',
  comments: Object.freeze([]),
  next: undefined,
  etag: undefined,
});

function numberOf(text: string | null): number | undefined {
  const value = Number(text);
  return text === null || text === '' || !Number.isFinite(value) ? undefined : value;
}

function shownResetOf(headers: ResponseLike['headers'], now: number): number | undefined {
  const reset = numberOf(headers.get('x-ratelimit-reset'));
  const retry = numberOf(headers.get('retry-after'));
  if (reset !== undefined) return reset * MILLISECONDS;
  return retry === undefined ? undefined : now + retry * MILLISECONDS;
}

function waitUntilOf(headers: ResponseLike['headers'], now: number): number | undefined {
  const retry = numberOf(headers.get('retry-after'));
  const reset = numberOf(headers.get('x-ratelimit-reset'));
  const spent = numberOf(headers.get('x-ratelimit-remaining')) === 0;
  if (retry !== undefined) return now + retry * MILLISECONDS;
  return spent && reset !== undefined ? reset * MILLISECONDS : undefined;
}

function limitedBy(status: number, headers: ResponseLike['headers']): boolean {
  const spent = numberOf(headers.get('x-ratelimit-remaining')) === 0;
  return status === 429 || spent || numberOf(headers.get('retry-after')) !== undefined;
}

function limitOf(headers: ResponseLike['headers'], now: number): RateLimit | undefined {
  const remaining = numberOf(headers.get('x-ratelimit-remaining'));
  const limit = numberOf(headers.get('x-ratelimit-limit'));
  return remaining === undefined || limit === undefined
    ? undefined
    : { remaining, limit, resetAt: shownResetOf(headers, now) };
}

async function settled<T>(
  promise: Promise<T>,
): Promise<
  { readonly kind: 'ok'; readonly value: T } | { readonly kind: 'failed'; readonly reason: unknown }
> {
  const [only] = await Promise.allSettled([promise]);
  return only.status === 'fulfilled'
    ? { kind: 'ok', value: only.value }
    : { kind: 'failed', reason: only.reason };
}

async function replyOf(response: ResponseLike, now: number): Promise<Reply> {
  const { status, headers } = response;
  if (status === 304) return { kind: 'ok', status, headers, body: [] };
  if (status === 401) return { kind: 'token' };
  if ((status === 403 || status === 429) && limitedBy(status, headers)) {
    return { kind: 'limit', status, resetAt: waitUntilOf(headers, now) };
  }
  if (status !== 200) return { kind: 'http', status };
  const parsed = await settled(response.json());
  return parsed.kind === 'ok'
    ? { kind: 'ok', status, headers, body: parsed.value }
    : { kind: 'answer', message: 'the answer is not JSON' };
}

function allowed(url: string): boolean {
  return URL.canParse(url) && new URL(url).origin === new URL(BOARD_CONFIG.apiRoot).origin;
}

function wireOf(deps: ReadDeps, now: number, held: RateLimit | undefined): Wire {
  let limit = held;
  const base = { Authorization: `Bearer ${deps.token}`, Accept: 'application/vnd.github+json' };
  const send: Wire['send'] = async (url, extra) => {
    if (!allowed(url)) return { kind: 'answer', message: `refused ${url}` };
    const method = extra.body === undefined ? 'GET' : 'POST';
    const headers = { ...base, ...extra.headers };
    const init = {
      method,
      headers,
      ...given('body', extra.body),
      cache: 'no-store',
      redirect: 'error',
    } as const;
    const sent = await settled(deps.fetch(url, init));
    if (sent.kind === 'failed') return { kind: 'network', message: errorMessage(sent.reason) };
    limit = limitOf(sent.value.headers, now);
    return replyOf(sent.value, now);
  };
  return { send, limit: () => limit };
}

function nextOf(headers: ResponseLike['headers']): string | undefined {
  const part = (headers.get('link') ?? '').split(',').find((item) => item.includes('rel="next"'));
  return part?.slice(part.indexOf('<') + 1, part.indexOf('>'));
}

async function pageOf(wire: Wire, url: string, tag: string | undefined): Promise<Page> {
  const reply = await wire.send(
    url,
    tag === undefined ? {} : { headers: { 'If-None-Match': tag } },
  );
  if (reply.kind !== 'ok') return reply;
  const comments = commentsOf(reply.body);
  if (comments === undefined)
    return { kind: 'answer', message: 'the answer is no list of comments' };
  const sent = reply.status === 304 ? tag : undefined;
  return {
    kind: 'ok',
    comments,
    next: nextOf(reply.headers),
    etag: reply.headers.get('etag') ?? sent,
  };
}

async function morePages(wire: Wire, page: Page, left: number): Promise<Page> {
  if (page.kind !== 'ok' || page.next === undefined || left === 0) return page;
  const next = await pageOf(wire, page.next, undefined);
  if (next.kind !== 'ok') return next;
  const joined = { ...next, comments: [...page.comments, ...next.comments], etag: page.etag };
  return morePages(wire, joined, left - 1);
}

async function pagesOf(wire: Wire, url: string, tag: string | undefined): Promise<Page> {
  return morePages(wire, await pageOf(wire, url, tag), MAX_PAGES - 1);
}

function queryOf(numbers: readonly number[]): string {
  const aliases = numbers.map(
    (number) =>
      `i${String(number)}: issue(number: ${String(number)}) { number title labels(first: 20) { nodes { name } } }`,
  );
  return [
    'query($owner: String!, $name: String!, $search: String!) {',
    'repository(owner: $owner, name: $name) {',
    'pullRequests(states: OPEN, first: 100) { totalCount nodes { number title url isDraft updatedAt body headRefOid author { login } labels(first: 20) { nodes { name } } closingIssuesReferences(first: 5) { nodes { number title labels(first: 20) { nodes { name } } } } commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes { __typename ... on CheckRun { name status conclusion } ... on StatusContext { context state description } } } } } } } } }',
    `sweepLog: issues(labels: ["${BOARD_CONFIG.sweepLogLabel}"], states: OPEN, first: 1) { nodes { number } }`,
    ...aliases,
    '}',
    'waiting: search(query: $search, type: ISSUE, first: 1) { issueCount }',
    '}',
  ].join('\n');
}

async function graphRead(
  wire: Wire,
  numbers: readonly number[],
  now: number,
): Promise<GraphAnswer | ReadFailure> {
  const { repo, apiRoot, waitLabel } = BOARD_CONFIG;
  const [owner, name] = repo.split('/');
  const search = `repo:${repo} is:issue is:open label:"${waitLabel}"`;
  const body = JSON.stringify({ query: queryOf(numbers), variables: { owner, name, search } });
  const reply = await wire.send(`${apiRoot}/graphql`, {
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (reply.kind !== 'ok') return reply;
  if (rateLimited(reply.body)) {
    return { kind: 'limit', status: reply.status, resetAt: waitUntilOf(reply.headers, now) };
  }
  const answer = graphOf(reply.body, numbers);
  return typeof answer === 'string' ? { kind: 'answer', message: answer } : answer;
}

function commentsURL(since: string): string {
  const query = { sort: 'updated', direction: 'asc', since, per_page: String(PAGE_SIZE) };
  return `${BOARD_CONFIG.apiRoot}/repos/${BOARD_CONFIG.repo}/issues/comments?${new URLSearchParams(query).toString()}`;
}

function sweepURL(sweepLog: number, now: number): string {
  const since = new Date(now - SWEEP_LOG_WINDOW_MS).toISOString();
  const query = new URLSearchParams({ since, per_page: String(PAGE_SIZE) }).toString();
  return `${BOARD_CONFIG.apiRoot}/repos/${BOARD_CONFIG.repo}/issues/${String(sweepLog)}/comments?${query}`;
}

function numbersOf(
  comments: readonly BoardComment[],
  pulls: readonly PullFacts[],
  now: number,
): readonly number[] {
  const closes = pulls
    .filter((pull) => pull.closing.length === 0)
    .flatMap((pull) => closedIssueOf(pull.body) ?? []);
  const all = [...heldIssues(comments, now), ...slotIssues(comments), ...closes];
  return [...new Set(all)].toSorted((a, b) => a - b);
}

function sinceOf(memory: ReaderMemory, full: boolean, now: number): string {
  const dayAgo = new Date(now - DAY_MS).toISOString();
  return full ? dayAgo : (newestFirst(memory.comments, (item) => item).at(0)?.updatedAt ?? dayAgo);
}

async function sweepPage(wire: Wire, full: boolean, sweepLog: number, now: number): Promise<Page> {
  return full ? pagesOf(wire, sweepURL(sweepLog, now), undefined) : NO_PAGE;
}

async function gather(
  wire: Wire,
  memory: ReaderMemory,
  full: boolean,
  now: number,
): Promise<Gathered | ReadFailure> {
  const url = commentsURL(sinceOf(memory, full, now));
  const tag = !full && memory.etag?.url === url ? memory.etag.etag : undefined;
  const page = await pagesOf(wire, url, tag);
  if (page.kind !== 'ok') return page;
  const held = full ? [] : memory.comments;
  const known = mergeComments(held, page.comments, memory.sweepLog, now);
  const graph = await graphRead(wire, numbersOf(known, memory.pulls, now), now);
  if (graph.kind !== 'ok') return graph;
  const sweepLog = graph.sweepLog ?? memory.sweepLog;
  const sweep = await sweepPage(wire, full, sweepLog, now);
  if (sweep.kind !== 'ok') return sweep;
  const comments = mergeComments(held, [...page.comments, ...sweep.comments], sweepLog, now);
  const etag = page.etag === undefined ? undefined : { url, etag: page.etag };
  return { kind: 'ok', comments, etag, graph, sweepLog };
}

export async function readOnce(deps: ReadDeps, memory: ReaderMemory): Promise<ReaderMemory> {
  const now = deps.now();
  const wire = wireOf(deps, now, memory.status.limit);
  const full = readKindOf(memory, now) === 'full';
  const got = await gather(wire, memory, full, now);
  const next: ReaderMemory =
    got.kind === 'ok'
      ? {
          comments: got.comments,
          pulls: got.graph.pulls,
          issues: got.graph.issues,
          sweepLog: got.sweepLog,
          questionsWaiting: got.graph.questionsWaiting,
          pullsTotal: got.graph.pullsTotal,
          etag: got.etag,
          lastFullAt: full ? now : memory.lastFullAt,
          status: { ...memory.status, lastOkAt: now, failure: undefined },
        }
      : { ...memory, status: { ...memory.status, failure: got } };
  const status = { ...next.status, limit: wire.limit() };
  return { ...next, status: { ...status, nextAt: now + delayAfter({ ...next, status }, now) } };
}
