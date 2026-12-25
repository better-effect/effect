import { timeout } from '@better-effect/core';
import { asResult, causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson, readText } from '@better-effect/tools-io';
import { ExecError } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { httpCall } from './airlocks/http-call.ts';
import type { Fetch, HTTPAnswer, HTTPRequest } from './airlocks/http-call.ts';
import { masked } from './gh-login.ts';
import { API_ORIGIN, requestOf } from './gh-request.ts';
import type { GhRequest } from './gh-request.ts';
import { writeRequestOf } from './gh-write-request.ts';
import { NO_ANSWER } from './http-lost.ts';

export const PAGES_MAX = 100;
const NEXT: Readonly<RegExp> = Object.freeze(/<([^>]+)>;\s*rel="next"/u);
const NOT_MODIFIED = 304;
const UNAUTHORIZED = 401;
const AGENT = 'agent-director';
const REDIRECT_FIRST = 300;
const UNREAD = 'the answer to the write cannot be read';

export type HTTPCall = (request: HTTPRequest) => Op<HTTPAnswer, TrackerError>;

export function httpCallOf(send: Fetch = fetch): HTTPCall {
  return (request) =>
    op<{ errors: TrackerError }>('github-http-request')(async (ctx) =>
      ctx.use(httpCall(send, request)),
    );
}

export interface HTTPExecInput {
  readonly call: HTTPCall;
  readonly token: () => Op<string, TrackerError>;
  readonly enabled: () => boolean;
  readonly writes?: () => boolean;
  readonly rotates?: () => boolean;
}

interface Client {
  readonly input: HTTPExecInput;
  token: string;
}

function headersOf(request: GhRequest, token: string): Readonly<Record<string, string>> {
  return {
    Accept: '*/*',
    Authorization: `token ${token}`,
    'User-Agent': AGENT,
    ...(request.etag === undefined ? {} : { 'If-None-Match': request.etag }),
    ...(request.body === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }),
  };
}

function headText(answer: HTTPAnswer): string {
  const lines = answer.headers.map(([name, value]) => `${name}: ${value}`);
  return [`HTTP/2.0 ${String(answer.status)} ${answer.statusText}`, ...lines, '', ''].join('\n');
}

function messageIn(value: unknown): string | undefined {
  const message = isRecord(value) ? value['message'] : undefined;
  return isString(message) ? message : undefined;
}

function refusalText(answer: HTTPAnswer): string {
  const parsed = parseJson(answer.text);
  const message = parsed.kind === 'ok' ? messageIn(parsed.value) : undefined;
  const status = `HTTP ${String(answer.status)}`;
  return message === undefined ? `gh: ${status}` : `gh: ${message} (${status})`;
}

function graphErrors(request: GhRequest, text: string): readonly string[] {
  if (request.body === undefined || request.write === true) return [];
  const parsed = parseJson(text);
  const errors = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['errors'] : [];
  return isArray(errors) ? errors.map((error) => messageIn(error) ?? 'unknown error') : [];
}

function nextOf(answer: HTTPAnswer): string | undefined {
  const link = answer.headers.find(([name]) => name.toLowerCase() === 'link')?.[1] ?? '';
  return NEXT.exec(link)?.[1];
}

interface Part {
  readonly output: ExecOutput;
  readonly next: string | undefined;
}

function partOf(request: GhRequest, answer: HTTPAnswer): Part | undefined {
  const head = request.headed ? headText(answer) : '';
  const { status, text } = answer;
  if (status === NOT_MODIFIED || status >= 400) {
    const output = { code: 1, stdout: `${head}${text}`, stderr: refusalText(answer) };
    return { output, next: undefined };
  }
  if (status >= 300) return undefined;
  const errors = graphErrors(request, text);
  if (errors.length > 0) {
    if (request.filtered) return undefined;
    const output = { code: 1, stdout: `${head}${text}`, stderr: `gh: ${errors.join('\n')}` };
    return { output, next: undefined };
  }
  const shown = request.project(text);
  if (shown === undefined) return undefined;
  return {
    output: { code: 0, stdout: `${head}${shown}`, stderr: '' },
    next: request.paged ? nextOf(answer) : undefined,
  };
}

function failedWrite(why: string): ExecOutput {
  return { code: 1, stdout: '', stderr: `gh: ${why}` };
}

function isRefused(client: Client, answer: HTTPAnswer): boolean {
  if (answer.status !== UNAUTHORIZED) return false;
  client.token = '';
  return true;
}

function sent(
  client: Client,
  request: GhRequest,
  url: string,
): Op<HTTPAnswer | ExecOutput | undefined> {
  return op('github-http-call')(async (ctx) => {
    const { method, body } = request;
    const headers = headersOf(request, client.token);
    const got = await ctx.use(settle(client.input.call({ url, method, headers, body })));
    if (got.kind === 'ok') return got.value;
    if (request.write !== true) return undefined;
    return failedWrite(got.kind === 'failure' ? got.error.message : NO_ANSWER);
  });
}

function unreadOf(request: GhRequest, answer: HTTPAnswer): ExecOutput | undefined {
  const landed = request.write === true && answer.status < REDIRECT_FIRST;
  return landed ? failedWrite(UNREAD) : undefined;
}

function answered(client: Client, request: GhRequest): Op<ExecOutput | undefined> {
  return op('github-http')(async (ctx) => {
    const parts: string[] = [];
    let url: string | undefined = request.url;
    for (let page = 1; url !== undefined; page += 1) {
      if (page > PAGES_MAX || !url.startsWith(`${API_ORIGIN}/`)) return undefined;
      const answer = await ctx.use(sent(client, request, url));
      if (answer === undefined || 'code' in answer) return answer;
      if (isRefused(client, answer)) return undefined;
      const part = partOf(request, answer);
      if (part === undefined) return unreadOf(request, answer);
      parts.push(part.output.stdout);
      if (part.output.code !== 0) {
        const stdout = masked(parts.join(''), client.token);
        const stderr = masked(part.output.stderr, client.token);
        return { code: part.output.code, stdout, stderr };
      }
      url = part.next;
    }
    return { code: 0, stdout: parts.join(''), stderr: '' };
  });
}

function tooLate(input: ExecInput): Op<never, ExecError> {
  return op<{ errors: ExecError }>('github-http-late')(async (ctx) =>
    Promise.resolve(
      ctx.fail(
        new ExecError({
          message: `${input.command}: no end after ${String(input.timeout)} ms`,
          command: [input.command, ...input.args],
          reason: 'timeout',
        }),
      ),
    ),
  );
}

function requestFor(input: HTTPExecInput, args: readonly string[]): GhRequest | undefined {
  const read = input.enabled() ? requestOf(args) : undefined;
  if (read !== undefined || input.writes?.() !== true) return read;
  const found = writeRequestOf(args);
  if (found?.bodyFile === undefined) return found?.request;
  const text = readText(found.bodyFile);
  if (text.kind !== 'ok') return undefined;
  return { ...found.request, body: JSON.stringify({ body: text.value }) };
}

export function httpExec(inner: Exec, input: HTTPExecInput): Exec {
  const client: Client = { input, token: '' };
  return (call) => {
    const request = call.command === 'gh' ? requestFor(input, call.args) : undefined;
    if (request === undefined) return inner(call);
    return op<{ errors: ExecError }>('github-http-exec')(async (ctx) => {
      if (client.token === '' || input.rotates?.() === true) {
        const read = await ctx.use(asResult(input.token()));
        if (read.kind === 'defect' || read.kind === 'aborted') return panic(causeOf(read));
        if (read.kind === 'failure') return ctx.use(inner(call));
        client.token = read.value;
      }
      const output = await ctx.use(
        timeout(answered(client, request), call.timeout, { orElse: () => tooLate(call) }),
      );
      return output ?? ctx.use(inner(call));
    });
  };
}
