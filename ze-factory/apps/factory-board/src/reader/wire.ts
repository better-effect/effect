import { errorMessage } from '@better-effect/kernel/guards';
import { MAX_PAGES, UNREACHABLE_HEADER, UNREACHABLE_VALUE } from '../config.ts';
import { given } from '../model/order.ts';
import type { BoardComment } from '../model/types.ts';
import { commentsOf } from './answers.ts';
import type { RateLimit, ReadDeps, ReadFailure, ResponseLike } from './types.ts';

export type Reply =
  | {
      readonly kind: 'ok';
      readonly status: number;
      readonly headers: ResponseLike['headers'];
      readonly body: unknown;
    }
  | ReadFailure;

export type Page =
  | {
      readonly kind: 'ok';
      readonly comments: readonly BoardComment[];
      readonly next: string | undefined;
      readonly etag: string | undefined;
      readonly notModified: boolean;
    }
  | ReadFailure;

export interface Wire {
  readonly send: (
    url: string,
    extra: { readonly headers?: Readonly<Record<string, string>>; readonly body?: string },
  ) => Promise<Reply>;
  readonly limit: () => RateLimit | undefined;
  readonly root: string;
}

const MILLISECONDS = 1000;
const BAD_GATEWAY = 502;
const UNREACHABLE = 'github not reachable';
export const NO_PAGE: Page = Object.freeze({
  kind: 'ok',
  comments: Object.freeze([]),
  next: undefined,
  etag: undefined,
  notModified: false,
});

function numberOf(text: string | null): number | undefined {
  const value = Number(text);
  return text === null || text === '' || !Number.isFinite(value) ? undefined : value;
}

export function waitUntilOf(headers: ResponseLike['headers'], now: number): number | undefined {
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

function shownResetOf(headers: ResponseLike['headers'], now: number): number | undefined {
  const reset = numberOf(headers.get('x-ratelimit-reset'));
  const retry = numberOf(headers.get('retry-after'));
  if (reset !== undefined) return reset * MILLISECONDS;
  return retry === undefined ? undefined : now + retry * MILLISECONDS;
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
  if (status === BAD_GATEWAY && headers.get(UNREACHABLE_HEADER) === UNREACHABLE_VALUE) {
    return { kind: 'network', message: UNREACHABLE };
  }
  if ((status === 403 || status === 429) && limitedBy(status, headers)) {
    return { kind: 'limit', status, resetAt: waitUntilOf(headers, now) };
  }
  if (status !== 200) return { kind: 'http', status };
  const parsed = await settled(response.json());
  return parsed.kind === 'ok'
    ? { kind: 'ok', status, headers, body: parsed.value }
    : { kind: 'answer', message: 'the answer is not JSON' };
}

function allowed(url: string, root: string): boolean {
  return URL.canParse(url) && url.startsWith(`${root}/`);
}

export function wireOf(deps: ReadDeps, now: number, held: RateLimit | undefined): Wire {
  let limit = held;
  const base = { Accept: 'application/vnd.github+json' };
  const send: Wire['send'] = async (url, extra) => {
    if (!allowed(url, deps.apiRoot)) return { kind: 'answer', message: `refused ${url}` };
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
  return { send, limit: () => limit, root: deps.apiRoot };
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
    notModified: reply.status === 304,
  };
}

async function morePages(wire: Wire, page: Page, left: number): Promise<Page> {
  if (page.kind !== 'ok' || page.next === undefined || left === 0) return page;
  const next = await pageOf(wire, page.next, undefined);
  if (next.kind !== 'ok') return next;
  const joined = {
    ...next,
    comments: [...page.comments, ...next.comments],
    etag: page.etag,
    notModified: page.notModified,
  };
  return morePages(wire, joined, left - 1);
}

export async function pagesOf(wire: Wire, url: string, tag: string | undefined): Promise<Page> {
  return morePages(wire, await pageOf(wire, url, tag), MAX_PAGES - 1);
}
