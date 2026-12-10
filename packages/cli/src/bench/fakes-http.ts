import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { op, run } from '@better-effect/core';

export type FakeUpstreams = AsyncDisposable & {
  readonly url: string;
};

export const UPSTREAM_LATENCY_MS = 5;

const answerAfter = (latencyMs: number, response: ServerResponse) =>
  op('answer-upstream')(async (ctx) => {
    await ctx.sleep(latencyMs, { signal: ctx.signal });
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{"ok":true}');
  });

export async function startFakeUpstreams(latencyMs: number): Promise<FakeUpstreams> {
  const answering = new Set<Promise<unknown>>();
  const server = createServer((_request, response) => {
    answering.add(run(answerAfter(latencyMs, response)));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close();
        reject(new TypeError('the fake upstream server has no TCP address'));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${String(address.port)}`,
        [Symbol.asyncDispose]: async () => {
          const closed = Promise.withResolvers<undefined>();
          server.close(() => {
            closed.resolve(undefined);
          });
          server.closeAllConnections();
          await closed.promise;
          await Promise.allSettled(answering);
        },
      });
    });
  });
}
