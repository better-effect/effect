import { createServer } from 'node:http';
import { stdin } from 'node:process';
import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { BridgeError } from '../model/error.ts';

export interface WebRequest {
  readonly url: string;
  readonly method: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

export interface WebReply {
  readonly status: number;
  readonly session: string | undefined;
  readonly text: string;
}

export interface Listener {
  readonly port: number;
  readonly next: () => Op<string, BridgeError>;
  readonly close: () => void;
}

const LOOPBACK = '127.0.0.1';
const INPUT_MAX = 1_000_000;
const BORDER = Object.freeze({
  classify: (thrown: unknown): BridgeError => new BridgeError({ message: errorMessage(thrown) }),
  retryOnError: false,
} as const);

export function httpExchange(request: WebRequest): Op<WebReply, BridgeError> {
  return airlock(BORDER)(async (signal) => {
    const response = await fetch(request.url, {
      method: request.method,
      redirect: 'error',
      signal,
      headers: request.headers,
      ...(request.body === undefined ? {} : { body: request.body }),
    });
    return {
      status: response.status,
      session: response.headers.get('mcp-session-id') ?? undefined,
      text: await response.text(),
    };
  });
}

export function loopbackListener(answer: (target: string) => boolean): Op<Listener, BridgeError> {
  return airlock(BORDER)(async () => {
    const waiting: ((target: string) => void)[] = [];
    const seen: string[] = [];
    const server = createServer((request, response) => {
      const target = request.url ?? '/';
      const accepted = answer(target);
      response.writeHead(accepted ? 200 : 400, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(accepted ? 'Signed in. Close this page.' : 'Not signed in.');
      if (!accepted) return;
      const taker = waiting.shift();
      if (taker === undefined) seen.push(target);
      else taker(target);
    });
    const port = await new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, LOOPBACK, () => {
        const address = server.address();
        resolve(typeof address === 'object' && address !== null ? address.port : 0);
      });
    });
    return {
      port,
      next: () =>
        airlock(BORDER)(async (signal) => {
          const ready = seen.shift();
          if (ready !== undefined) return ready;
          return new Promise<string>((resolve, reject) => {
            waiting.push(resolve);
            signal.addEventListener('abort', () => {
              reject(new BridgeError({ message: 'the sign-in was stopped' }));
            });
          });
        }),
      close: () => {
        server.close();
      },
    };
  });
}

export function standardInput(): Op<string, BridgeError> {
  return airlock(BORDER)(async () => {
    let text = '';
    for await (const chunk of stdin) {
      text += String(chunk);
      if (text.length > INPUT_MAX) return '';
    }
    return text;
  });
}
