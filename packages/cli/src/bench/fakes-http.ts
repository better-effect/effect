import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A running fake upstream; disposing it closes the server. */
export type FakeUpstreams = AsyncDisposable & {
  /** Base URL, for example `http://127.0.0.1:41234`. */
  readonly url: string;
};

/** Latency of the fake upstreams in the harness (milliseconds). */
export const UPSTREAM_LATENCY_MS = 5;

/** Starts a `node:http` server on a free local port that answers every request with 200 and `{"ok":true}` after `latencyMs`. */
export function startFakeUpstreams(latencyMs: number): Promise<FakeUpstreams> {
  const server = createServer((_request, response) => {
    setTimeout(() => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"ok":true}');
    }, latencyMs);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${String(port)}`,
        [Symbol.asyncDispose]: () =>
          new Promise<void>((done) => {
            server.close(() => {
              done();
            });
            server.closeAllConnections();
          }),
      });
    });
  });
}
