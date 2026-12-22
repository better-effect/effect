import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';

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
  readonly fetch: UpstreamFetch;
  readonly token: TokenSource;
  readonly files: ReadonlyMap<string, StaticFile>;
  readonly port: () => number;
}

export type ProxyStart =
  | { readonly kind: 'ok'; readonly handle: (request: ProxyRequest) => Promise<ProxyReply> }
  | { readonly kind: 'failure'; readonly message: string };

export const startProxy: (deps: ProxyDeps) => Promise<ProxyStart> = notImplemented;
