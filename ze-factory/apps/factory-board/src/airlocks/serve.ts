import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import process, { argv, env } from 'node:process';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { BoardError } from './board-error.ts';

const HOST = '127.0.0.1';
const BASE = `http://${HOST}`;
const DEFAULT_PORT = 4180;
const OK = 200;
const NOT_FOUND = 404;
const FAILED = 1;
const ROUTES = Object.freeze([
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

interface Served {
  readonly body: Buffer;
  readonly type: string;
}

function serveBoard(folder: string, rawPort: string | undefined): SyncResult<string, BoardError> {
  return airlockSync(
    () => {
      const port = rawPort === undefined || rawPort === '' ? DEFAULT_PORT : Number(rawPort);
      const files = new Map<string, Served>();
      for (const route of ROUTES) {
        const served = { body: readFileSync(join(folder, route.file)), type: route.type };
        for (const path of route.paths) files.set(path, served);
      }
      const server = createServer((request, response) => {
        const target = request.url ?? '/';
        const found = URL.canParse(target, BASE)
          ? files.get(new URL(target, BASE).pathname)
          : undefined;
        response.writeHead(found === undefined ? NOT_FOUND : OK, {
          'content-type': found?.type ?? 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
        });
        response.end(found?.body ?? 'not found');
      });
      server.on('error', (error) => {
        console.error(`factory board: ${errorMessage(error)}`);
        process.exitCode = FAILED;
      });
      server.listen(port, HOST, () => {
        const bound = server.address();
        const real = typeof bound === 'object' && bound !== null ? bound.port : port;
        console.log(`factory board: ${BASE}:${String(real)}/`);
      });
      return `${BASE}:${String(port)}/`;
    },
    (thrown) => {
      console.error(`factory board: ${errorMessage(thrown)}`);
      return new BoardError({ message: errorMessage(thrown) });
    },
  );
}

if (serveBoard(argv[2] ?? 'dist', env['PORT']).kind !== 'ok') {
  process.exitCode = FAILED;
}
