import { ok } from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';
import { describe, expect, it } from '@rstest/core';
import { valueOf } from '@better-effect/tools-test-support/results';
import { getJson } from '../src/airlocks/github-io.ts';

const TOKEN = 'secret-token-value';
const PULL_PATH = '/repos/better-effect/effect/pulls/11';
const API_VERSION_HEADER = 'x-github-api-version';

interface Received {
  readonly url: string;
  readonly authorization: string | undefined;
  readonly accept: string | undefined;
  readonly apiVersion: string | undefined;
}

interface Harness {
  readonly origin: string;
  readonly received: readonly Received[];
  readonly close: () => Promise<void>;
}

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

function headerOf(headers: IncomingHttpHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

async function closeServer(server: Server): Promise<void> {
  const closed = once(server, 'close');
  server.closeAllConnections();
  server.close();
  await closed;
}

async function start(handler: Handler): Promise<Harness> {
  const received: Received[] = [];
  const server = createServer((request, response) => {
    received.push({
      url: request.url ?? '',
      authorization: headerOf(request.headers, 'authorization'),
      accept: headerOf(request.headers, 'accept'),
      apiVersion: headerOf(request.headers, API_VERSION_HEADER),
    });
    handler(request, response);
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    received,
    close: async () => {
      await closeServer(server);
    },
  };
}

async function withServer(
  handler: Handler,
  body: (harness: Harness) => Promise<void>,
): Promise<void> {
  const harness = await start(handler);
  try {
    await body(harness);
  } finally {
    await harness.close();
  }
}

const answering =
  (status: number, body: string): Handler =>
  (request, response) => {
    request.resume();
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
  };

describe('github-io', () => {
  it('[QV-16] getJson returns the parsed answer and sends the token and GitHub headers', async () => {
    await withServer(answering(200, '{"value":42}'), async (harness) => {
      const outcome = await getJson(harness.origin, PULL_PATH, TOKEN);
      expect(outcome.kind).toBe('ok');
      expect(valueOf(outcome)).toStrictEqual({ value: 42 });
      const [received] = harness.received;
      expect(received?.authorization).toBe(`Bearer ${TOKEN}`);
      expect(received?.accept).toBe('application/vnd.github+json');
      expect(received?.apiVersion).toBeDefined();
    });
  });

  it('[QV-17] an HTTP error becomes one ScriptIoError that names the status and the URL but not the token', async () => {
    for (const status of [404, 500]) {
      await withServer(answering(status, '{"message":"no"}'), async (harness) => {
        const outcome = await getJson(harness.origin, PULL_PATH, TOKEN);
        expect(outcome.kind).toBe('failure');
        ok(outcome.kind === 'failure');
        expect(outcome.error.message).toContain(String(status));
        expect(outcome.error.message).toContain(harness.origin);
        expect(outcome.error.message).not.toContain(TOKEN);
      });
    }
  });

  it('[QV-18] a body that is not JSON becomes a ScriptIoError', async () => {
    await withServer(answering(200, 'not json'), async (harness) => {
      const outcome = await getJson(harness.origin, PULL_PATH, TOKEN);
      expect(outcome.kind).toBe('failure');
    });
  });

  it('[QV-19] a closed port becomes a ScriptIoError and does not hang', async () => {
    const harness = await start(answering(200, '{}'));
    const origin = harness.origin;
    await harness.close();
    const outcome = await getJson(origin, PULL_PATH, TOKEN);
    expect(outcome.kind).toBe('failure');
  });

  it('[QV-20] a server that never answers is cut by the timeout', async () => {
    await withServer(
      (request) => {
        request.resume();
      },
      async (harness) => {
        const outcome = await getJson(harness.origin, PULL_PATH, TOKEN, 100);
        expect(outcome.kind).toBe('failure');
      },
    );
  });

  it('[QV-25] a path that would leave the origin is refused before any request', async () => {
    await withServer(answering(200, '{}'), async (first) => {
      await withServer(answering(200, '{}'), async (second) => {
        const host = second.origin.slice('http://'.length);
        const paths: readonly string[] = [
          `//${host}/repos/x`,
          `${second.origin}/repos/x`,
          `/\\${host}/repos/x`,
          '/repos/../secret',
          '/not-repos/x',
        ];
        for (const path of paths) {
          const outcome = await getJson(first.origin, path, TOKEN);
          expect(outcome.kind).toBe('failure');
        }
        expect(first.received).toHaveLength(0);
        expect(second.received).toHaveLength(0);
      });
    });
  });

  it('[QV-26] a redirect is an error and the token reaches no second server', async () => {
    await withServer(answering(200, '{}'), async (second) => {
      const redirecting: Handler = (request, response) => {
        request.resume();
        response.writeHead(302, { location: `${second.origin}/steal` });
        response.end();
      };
      await withServer(redirecting, async (first) => {
        const outcome = await getJson(first.origin, PULL_PATH, TOKEN);
        expect(outcome.kind).toBe('failure');
        expect(second.received).toHaveLength(0);
        expect(first.received).toHaveLength(1);
      });
    });
  });
});
