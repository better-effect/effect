import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { airlock, err, ok, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ScriptIoError } from '../script-io-error.ts';

export const GITHUB_TIMEOUT_MS = 30_000;
export const GITHUB_ACCEPT = 'application/vnd.github+json';
export const GITHUB_API_VERSION = '2022-11-28';
export const GITHUB_USER_AGENT = 'better-effect-queue-verdict';
export const REPOSITORY_PATH_PREFIX = '/repos/';

const STATUS_SUCCESS_FIRST = 200;
const STATUS_SUCCESS_LAST = 299;

interface Reply {
  readonly status: number;
  readonly text: string;
}

const failing = (message: (thrown: unknown) => string): Airlock<ScriptIoError> =>
  airlock({
    classify: (thrown) => new ScriptIoError({ message: message(thrown) }),
    retryOnError: false,
  });

const reasonOf = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown);

function refused(origin: string, path: string): Result<URL, ScriptIoError> {
  return err(new ScriptIoError({ message: `GET ${path} is refused: it leaves ${origin}` }));
}

function guarded(origin: string, path: string): Result<URL, ScriptIoError> {
  if (!path.startsWith(REPOSITORY_PATH_PREFIX) || path.includes('\\')) {
    return refused(origin, path);
  }
  if (!URL.canParse(origin) || !URL.canParse(path, origin)) return refused(origin, path);
  const url = new URL(path, origin);
  const sameOrigin = url.origin === new URL(origin).origin;
  return sameOrigin && url.pathname.startsWith(REPOSITORY_PATH_PREFIX)
    ? ok(url)
    : refused(origin, path);
}

async function exchange(
  url: URL,
  token: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<Reply> {
  const options = {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: GITHUB_ACCEPT,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      'User-Agent': GITHUB_USER_AGENT,
    },
    timeout: timeoutMs,
    signal,
  };
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return await new Promise<Reply>((resolve, reject) => {
    const request = send(url, options, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        resolve({
          status: response.statusCode ?? 0,
          text: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    request.on('timeout', () => {
      request.destroy(new ScriptIoError({ message: `no answer within ${String(timeoutMs)} ms` }));
    });
    request.on('error', reject);
    request.end();
  });
}

async function receive(
  url: URL,
  token: string,
  timeoutMs: number,
): Promise<Result<Reply, ScriptIoError>> {
  const call = failing((thrown) => `GET ${url.href} failed: ${reasonOf(thrown)}`);
  return await run(call(async (signal) => await exchange(url, token, timeoutMs, signal)));
}

async function parse(url: URL, text: string): Promise<Result<unknown, ScriptIoError>> {
  const call = failing(() => `GET ${url.href}: the body is not JSON`);
  return await run(call((): unknown => JSON.parse(text)));
}

export async function getJson(
  origin: string,
  path: string,
  token: string,
  timeoutMs: number = GITHUB_TIMEOUT_MS,
): Promise<Result<unknown, ScriptIoError>> {
  const url = guarded(origin, path);
  if (url.kind !== 'ok') return url;
  const reply = await receive(url.value, token, timeoutMs);
  if (reply.kind !== 'ok') return reply;
  const { status, text } = reply.value;
  if (status < STATUS_SUCCESS_FIRST || status > STATUS_SUCCESS_LAST) {
    return err(new ScriptIoError({ message: `GET ${url.value.href}: HTTP ${String(status)}` }));
  }
  return await parse(url.value, text);
}
