async function timerReply(workspace: ReadWorkspace, url: URL): Promise<ProxyReply> {
  if (!workspace.timer || url.search.length > 0) return forbidden();
  const [timer] = await Promise.allSettled([workspace.timer()]);
  const result = timer.status === 'fulfilled' ? timer.value : undefined;
  return {
    status: OK,
    headers: {
      ...SECURITY,
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(result ?? null),
  };
}

import type { ReadWorkspace, Profile } from '../model/workflow.ts';
import { causeOf } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { errorMessage, isRecord, isString } from '@better-effect/kernel/guards';
import { API_PREFIX, BOARD_CONFIG, UNREACHABLE_HEADER, UNREACHABLE_VALUE } from '../config.ts';

export interface ProxyRequest {
  readonly method: string;
  readonly target: string;
  readonly host: string | undefined;
  readonly origin: string | undefined;
  readonly fetchSite: string | undefined;
  readonly ifNoneMatch: string | undefined;
  readonly body: unknown;
  readonly tooLarge: boolean;
}

export interface ProxyReply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | Uint8Array;
}

export interface UpstreamInit {
  readonly method: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly redirect: 'error';
}

export interface UpstreamResponse {
  readonly status: number;
  readonly headers: { readonly get: (name: string) => string | null };
  readonly text: () => Promise<string>;
}

export type UpstreamFetch = (url: string, init: UpstreamInit) => Promise<UpstreamResponse>;

export type TokenSource = () => Promise<Result<string, unknown>>;

export interface StaticFile {
  readonly body: string | Uint8Array;
  readonly type: string;
}

export const STATIC_ROUTES = Object.freeze([
  Object.freeze({
    paths: Object.freeze(['/', '/index.html']),
    file: 'index.html',
    type: 'text/html; charset=utf-8',
  }),
  Object.freeze({
    paths: Object.freeze(['/board.js']),
    file: 'board.js',
    type: 'text/javascript; charset=utf-8',
  }),
  Object.freeze({
    paths: Object.freeze(['/board.css']),
    file: 'board.css',
    type: 'text/css; charset=utf-8',
  }),
]);

export interface ProxyDeps {
  readonly workspace?: ReadWorkspace | undefined;
  readonly fetch: UpstreamFetch;
  readonly token: TokenSource;
  readonly files: ReadonlyMap<string, StaticFile>;
  readonly port: () => number;
}

export type ProxyStart =
  | { readonly kind: 'ok'; readonly handle: (request: ProxyRequest) => Promise<ProxyReply> }
  | { readonly kind: 'failure'; readonly message: string };

interface UpstreamCall {
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly extra: Readonly<Record<string, string>>;
  readonly body?: string;
}

interface Sent {
  readonly status: number;
  readonly headers: UpstreamResponse['headers'];
  readonly text: string;
}

type Obtained =
  | { readonly kind: 'ok'; readonly token: string }
  | { readonly kind: 'failure'; readonly cause: string };

type Route = 'comments' | 'graphql';

const FORBIDDEN = 403;
const NOT_FOUND = 404;
const TOO_LARGE = 413;
const BAD_GATEWAY = 502;
const UNAUTHORIZED = 401;
const OK = 200;
const LOCAL_NAMES = Object.freeze(['127.0.0.1', 'localhost']);
const SAME_ORIGIN = 'same-origin';
const GRAPHQL_PATH = `${API_PREFIX}/graphql`;
const COMMENTS_PREFIX = `${API_PREFIX}/repos/${BOARD_CONFIG.repo}/issues/`;
const GRAPH_KEYS = Object.freeze(['query', 'variables']);
const KEPT_HEADERS = Object.freeze([
  'content-type',
  'etag',
  'retry-after',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
  'x-ratelimit-used',
  'x-ratelimit-resource',
]);
const SECURITY: Readonly<Record<string, string>> = Object.freeze({
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
});
const ISSUE_COMMENTS: RegExp = Object.freeze(/^[1-9][0-9]*\/comments$/u);
const REPOSITORY_PATH: RegExp = Object.freeze(/^\/repositories\/[0-9]+(\/.*)$/u);
const LINK_PART: RegExp = Object.freeze(/^\s*<([^>]*)>\s*(;.*)?$/u);
const IGNORED: RegExp = Object.freeze(/^(?:[\s,\uFEFF]|#[^\n\r]*)*/u);
const READ_START: RegExp = Object.freeze(/^(?:\{|query(?![_0-9A-Za-z]))/u);
const WRITE_WORD: RegExp = Object.freeze(
  /(?<![_0-9A-Za-z])(?:mutation|subscription)(?![_0-9A-Za-z])/u,
);

function plain(status: number, text: string): ProxyReply {
  const headers = {
    ...SECURITY,
    'content-type': 'text/plain; charset=utf-8',
    'x-frame-options': 'DENY',
  };
  return { status, headers, body: text };
}

function unreachable(): ProxyReply {
  const reply = plain(BAD_GATEWAY, 'github not reachable');
  return { ...reply, headers: { ...reply.headers, [UNREACHABLE_HEADER]: UNREACHABLE_VALUE } };
}

function forbidden(): ProxyReply {
  return plain(FORBIDDEN, 'forbidden');
}

async function obtain(source: TokenSource): Promise<Obtained> {
  const result = await source();
  if (result.kind !== 'ok') return { kind: 'failure', cause: errorMessage(causeOf(result)) };
  const token = result.value.trim();
  return token === '' ? { kind: 'failure', cause: 'the token is empty' } : { kind: 'ok', token };
}

function guardOf(request: ProxyRequest, port: number): string | undefined {
  const { host, origin } = request;
  const own = host !== undefined && LOCAL_NAMES.some((name) => host === `${name}:${String(port)}`);
  return own && (origin === undefined || origin === `http://${host}`) ? host : undefined;
}

function urlOf(target: string, host: string): URL | undefined {
  const base = `http://${host}`;
  if (!target.startsWith('/') || !URL.canParse(target, base)) return undefined;
  const url = new URL(target, base);
  return url.host === host ? url : undefined;
}

function routeOf(method: string, pathname: string): Route | undefined {
  if (method === 'POST' && pathname === GRAPHQL_PATH) return 'graphql';
  if (method !== 'GET' || !pathname.startsWith(COMMENTS_PREFIX)) return undefined;
  const rest = pathname.slice(COMMENTS_PREFIX.length);
  return rest === 'comments' || ISSUE_COMMENTS.test(rest) ? 'comments' : undefined;
}

function isReadQuery(query: string): boolean {
  return READ_START.test(query.replace(IGNORED, '')) && !WRITE_WORD.test(query);
}

function graphBodyOf(body: unknown): string | undefined {
  if (!isRecord(body) || !Object.keys(body).every((key) => GRAPH_KEYS.includes(key))) {
    return undefined;
  }
  const { query, variables } = body;
  if (!isString(query) || !isReadQuery(query)) return undefined;
  if (variables !== undefined && !isRecord(variables)) return undefined;
  return JSON.stringify({ query, variables });
}

function localPath(pathname: string): string | undefined {
  if (pathname.startsWith(`/repos/${BOARD_CONFIG.repo}/`)) return pathname;
  const rest = REPOSITORY_PATH.exec(pathname)?.[1];
  return rest === undefined ? undefined : `/repos/${BOARD_CONFIG.repo}${rest}`;
}

function linkPart(part: string, host: string): readonly string[] {
  const found = LINK_PART.exec(part);
  const target = found?.[1];
  if (target === undefined || !URL.canParse(target)) return [];
  const url = new URL(target);
  const path = url.origin === BOARD_CONFIG.apiRoot ? localPath(url.pathname) : undefined;
  return path === undefined
    ? []
    : [`<http://${host}${API_PREFIX}${path}${url.search}>${found?.[2] ?? ''}`];
}

function linkThrough(link: string | null, host: string): string | undefined {
  const kept = (link ?? '').split(',').flatMap((part) => linkPart(part, host));
  return kept.length === 0 ? undefined : kept.join(', ');
}

function replyOf(sent: Sent, host: string): ProxyReply {
  const kept = KEPT_HEADERS.flatMap((name) => {
    const value = sent.headers.get(name);
    return value === null ? [] : [[name, value] as const];
  });
  const link = linkThrough(sent.headers.get('link'), host);
  const headers = {
    ...Object.fromEntries(kept),
    ...(link === undefined ? {} : { link }),
    ...SECURITY,
  };
  return { status: sent.status, headers, body: sent.text };
}

function initOf(call: UpstreamCall, token: string): UpstreamInit {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'factory-board',
    ...call.extra,
  };
  const body = call.body === undefined ? {} : { body: call.body };
  return { method: call.method, headers, ...body, redirect: 'error' };
}

async function send(deps: ProxyDeps, call: UpstreamCall, token: string): Promise<Sent | undefined> {
  const exchange = async (): Promise<Sent> => {
    const response = await deps.fetch(call.url, initOf(call, token));
    return { status: response.status, headers: response.headers, text: await response.text() };
  };
  const [settled] = await Promise.allSettled([exchange()]);
  return settled.status === 'fulfilled' ? settled.value : undefined;
}

function staticReply(request: ProxyRequest, url: URL, deps: ProxyDeps): ProxyReply {
  if (request.method !== 'GET') return forbidden();
  const found = deps.files.get(url.pathname);
  if (found === undefined) return plain(NOT_FOUND, 'not found');
  const headers = { ...SECURITY, 'content-type': found.type, 'x-frame-options': 'DENY' };
  return { status: OK, headers, body: found.body };
}

function callOf(request: ProxyRequest, url: URL, route: Route): UpstreamCall | ProxyReply {
  if (route === 'comments') {
    const extra = request.ifNoneMatch === undefined ? {} : { 'If-None-Match': request.ifNoneMatch };
    const path = url.pathname.slice(API_PREFIX.length);
    return { method: 'GET', url: `${BOARD_CONFIG.apiRoot}${path}${url.search}`, extra };
  }
  if (request.tooLarge) return plain(TOO_LARGE, 'too large');
  const body = graphBodyOf(request.body);
  if (body === undefined) return forbidden();
  const extra = { 'Content-Type': 'application/json' };
  return { method: 'POST', url: `${BOARD_CONFIG.apiRoot}/graphql`, extra, body };
}

function isReply(value: UpstreamCall | ProxyReply): value is ProxyReply {
  return 'status' in value;
}

function startFailure(cause: string): ProxyStart {
  return { kind: 'failure', message: `gh gave no token (${cause}). Run: gh auth login` };
}

export async function startProxy(deps: ProxyDeps): Promise<ProxyStart> {
  const first = await obtain(deps.token);
  if (first.kind === 'failure') return startFailure(first.cause);
  let token = first.token;
  const retried = async (call: UpstreamCall, refused: Sent): Promise<Sent | undefined> => {
    const again = await obtain(deps.token);
    if (again.kind === 'failure') return refused;
    token = again.token;
    return send(deps, call, token);
  };
  const forward = async (call: UpstreamCall, host: string): Promise<ProxyReply> => {
    const sent = await send(deps, call, token);
    const final = sent?.status === UNAUTHORIZED ? await retried(call, sent) : sent;
    return final === undefined ? unreachable() : replyOf(final, host);
  };
  const api = async (request: ProxyRequest, url: URL, host: string): Promise<ProxyReply> => {
    const route = routeOf(request.method, url.pathname);
    const crossSite = request.fetchSite !== undefined && request.fetchSite !== SAME_ORIGIN;
    if (crossSite) return forbidden();
    if (
      deps.workspace &&
      request.method === 'GET' &&
      ['/api/timer', '/api/catalog', '/api/queue', '/api/history'].includes(url.pathname)
    ) {
      return workspaceReply(deps.workspace, url);
    }
    if (route === undefined) return forbidden();
    const call = callOf(request, url, route);
    return isReply(call) ? call : forward(call, host);
  };
  const handle = async (request: ProxyRequest): Promise<ProxyReply> => {
    const host = guardOf(request, deps.port());
    const url = host === undefined ? undefined : urlOf(request.target, host);
    if (host === undefined || url === undefined) return forbidden();
    const inApi = request.target.startsWith(API_PREFIX) || url.pathname.startsWith(API_PREFIX);
    return inApi ? api(request, url, host) : staticReply(request, url, deps);
  };
  return { kind: 'ok', handle };
}

function idleProfiles(url: URL): Profile[] | undefined {
  const slots = url.searchParams.getAll('slot');
  const models = url.searchParams.getAll('model');
  const profiles: Profile[] = [];
  for (const [index, id] of slots.entries()) {
    const model = models[index] ?? '';
    if (![id, model].every((v) => /^[a-zA-Z0-9._:@/+-]{1,160}$/u.test(v))) return undefined;
    profiles.push({ id, model });
  }
  return profiles;
}
async function workspaceReply(workspace: ReadWorkspace, url: URL): Promise<ProxyReply> {
  const profiles = idleProfiles(url);
  if (!profiles) return forbidden();
  const param = (key: string) => url.searchParams.get(key) ?? '';
  const worker = param('worker');
  const model = param('model');
  const invalidQueue = () =>
    url.pathname === '/api/queue' &&
    ![worker, model].every((v) => /^[a-zA-Z0-9._:@/+-]{1,160}$/u.test(v));
  if (invalidQueue()) return forbidden();
  if (url.pathname === '/api/timer') return timerReply(workspace, url);
  const history = url.pathname === '/api/history';
  const id = url.searchParams.get('number') ?? '';
  const invalidHistory = () =>
    !workspace.history || !/^[1-9]\d{0,8}$/u.test(id) || url.searchParams.size !== 1;
  if (history && invalidHistory()) return forbidden();
  const read = async () => {
    if (history) return workspace.history?.(Number(id));
    if (url.pathname === '/api/catalog')
      return workspace.catalog(url.searchParams.get('verify') === '1', profiles);
    return await workspace.queue(worker, model, url.searchParams.get('preview') === '1');
  };
  const [result] = await Promise.allSettled([read()]);
  if (result.status === 'rejected' || result.value === undefined)
    return plain(503, 'Workspace temporarily unavailable');
  return {
    status: OK,
    headers: { ...SECURITY, 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(result.value),
  };
}
