import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import process, { argv, env } from 'node:process';
import { promisify } from 'node:util';
import { airlock, airlockSync, causeOf, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { PROXY_BODY_MAX, UPSTREAM_TIMEOUT_MS } from '../config.ts';
import { STATIC_ROUTES, startProxy } from '../server/proxy.ts';
import type { ProxyRequest } from '../server/proxy.ts';
import { BoardError } from './board-error.ts';
import { timedExchange } from './upstream.ts';

interface ReadBody {
  readonly text: string;
  readonly tooLarge: boolean;
}

const HOST = '127.0.0.1';
const BASE = `http://${HOST}`;
const DEFAULT_PORT = 4180;
const FAILED = 1;
const GH_TIMEOUT_MS = 10_000;

function ghToken(): Op<string, BoardError> {
  const reader = airlock({
    classify: (thrown) => new BoardError({ message: errorMessage(thrown) }),
    retryOnError: false,
  });
  return reader(async (signal) => {
    const runFile = promisify(execFile);
    const { stdout } = await runFile('gh', ['auth', 'token', '--hostname', 'github.com'], {
      timeout: GH_TIMEOUT_MS,
      signal,
    });
    return stdout;
  });
}

function serveBoard(folder: string, rawPort: string | undefined): Op<string, BoardError> {
  const serving = airlock({
    classify: (thrown) => new BoardError({ message: errorMessage(thrown) }),
    retryOnError: false,
  });
  return serving(async (signal) => {
    const requested = rawPort === undefined || rawPort === '' ? DEFAULT_PORT : Number(rawPort);
    let bound = requested;
    const loaded = await Promise.all(
      STATIC_ROUTES.map(async (route) => ({
        route,
        body: await readFile(join(folder, route.file), { signal }),
      })),
    );
    const files = new Map(
      loaded.flatMap(({ route, body }) =>
        route.paths.map((path) => [path, { body, type: route.type }] as const),
      ),
    );
    const proxy = await startProxy({
      fetch: async (url, init) => {
        const result = await timedExchange(globalThis.fetch, UPSTREAM_TIMEOUT_MS, url, init)({});
        if (result.kind === 'ok') return result.value;
        return Promise.reject(new BoardError({ message: errorMessage(causeOf(result)) }));
      },
      token: async () => ghToken()({}),
      files,
      port: () => bound,
    });
    if (proxy.kind === 'failure') return Promise.reject(new BoardError({ message: proxy.message }));
    const readBody = async (request: IncomingMessage): Promise<ReadBody> =>
      new Promise((resolve) => {
        const chunks: Buffer[] = [];
        let size = 0;
        request.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size <= PROXY_BODY_MAX) chunks.push(chunk);
        });
        request.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ text, tooLarge: size > PROXY_BODY_MAX });
        });
        request.on('error', () => {
          resolve({ text: '', tooLarge: false });
        });
      });
    const headerOf = (request: IncomingMessage, name: string): string | undefined => {
      const value = request.headers[name];
      return typeof value === 'string' ? value : undefined;
    };
    const parsed = (text: string): unknown => {
      const result = airlockSync(
        () => {
          const value: unknown = JSON.parse(text);
          return value;
        },
        (thrown) => new BoardError({ message: errorMessage(thrown) }),
      );
      return text === '' || result.kind !== 'ok' ? undefined : result.value;
    };
    const requestOf = async (request: IncomingMessage): Promise<ProxyRequest> => {
      const method = request.method ?? 'GET';
      const body = method === 'POST' ? await readBody(request) : { text: '', tooLarge: false };
      return {
        method,
        target: request.url ?? '/',
        host: headerOf(request, 'host'),
        origin: headerOf(request, 'origin'),
        fetchSite: headerOf(request, 'sec-fetch-site'),
        ifNoneMatch: headerOf(request, 'if-none-match'),
        body: parsed(body.text),
        tooLarge: body.tooLarge,
      };
    };
    const answer = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
      const answering = serving(async () => {
        const reply = await proxy.handle(await requestOf(request));
        response.writeHead(reply.status, reply.headers);
        response.end(reply.body);
      });
      const result = await answering({}, { signal });
      if (result.kind !== 'ok') response.destroy();
    };
    const inflight = new Set<Promise<void>>();
    const server = createServer((request, response) => {
      const running = answer(request, response);
      inflight.add(running);
      response.once('close', () => {
        inflight.delete(running);
      });
    });
    bound = await new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(requested, HOST, () => {
        const address = server.address();
        resolve(typeof address === 'object' && address !== null ? address.port : requested);
      });
    });
    server.on('error', (error) => {
      console.error(`factory board: ${errorMessage(error)}`);
      process.exitCode = FAILED;
    });
    return `${BASE}:${String(bound)}/`;
  });
}

runMain(serveBoard(argv[2] ?? 'dist', env['PORT']), {
  exitCode: () => FAILED,
  report: (result) => {
    if (result.kind === 'ok') console.log(`factory board: ${result.value}`);
    if (result.kind === 'failure') console.error(`factory board: ${result.error.message}`);
    if (result.kind === 'defect') console.error(result.defect);
  },
});
