/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */

/** A running fake upstream; disposing it closes the server. */
export type FakeUpstreams = AsyncDisposable & {
  /** Base URL, for example `http://127.0.0.1:41234`. */
  readonly url: string;
};

/** Latency of the fake upstreams in the harness (milliseconds). */
export const UPSTREAM_LATENCY_MS = 5;

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Starts a `node:http` server on a free local port that answers every request with 200 and `{"ok":true}` after `latencyMs`. */
export function startFakeUpstreams(_latencyMs: number): Promise<FakeUpstreams> {
  return notImplemented();
}
