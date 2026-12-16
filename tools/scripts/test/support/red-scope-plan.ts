import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { execPath } from 'node:process';
import { ok } from '@better-effect/core';
import type { GetJson } from '../../red-scope-plan.ts';
import { NODE_ARGS, cleanEnv } from './pr-frozen.ts';
import type { ProcessResult, Repo, Variables } from './pr-frozen.ts';
import { RED_SCOPE_SCRIPT } from './red-scope.ts';

export const NOTE_PREFIX = 'RED scope (DL-423): the approved red-files list was not read: ';

export const TOKEN = 'secret-token-value';

export const REPOSITORY = 'better-effect/effect';

export const ISSUE = 2759;

export const PLAN_AT = '2026-12-09T19:23:55Z';

export const VERDICT_AT = '2026-12-10T03:16:00Z';

export const EDITED_AT = '2026-12-10T05:00:00Z';

export const LISTED_JSON = 'tools/scripts/clean-room-allow.json';

export const UNLISTED_JSON = 'tools/tsconfig.spec.json';

export interface FakeComment {
  readonly id: number;
  readonly body: string;
  readonly author_association: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface CommentOptions {
  readonly id?: number;
  readonly association?: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface VerdictOptions extends CommentOptions {
  readonly verdict?: 'APPROVED' | 'CHANGES_REQUESTED';
  readonly stage?: string;
}

export interface Request {
  readonly path: string;
  readonly authorization: string | undefined;
}

export interface Fake {
  readonly origin: string;
  readonly requests: readonly Request[];
  readonly close: () => Promise<void>;
}

export interface FakeOptions {
  readonly status?: number;
}

export interface Call {
  readonly origin: string;
  readonly path: string;
  readonly token: string;
}

export function allowedHeading(issue: number): string {
  return `RED scope (DL-423): allowed by the approved red-files list of #${String(issue)}:`;
}

export function unlistedLine(file: string, issue: number): string {
  return `${file} is not in the approved red-files list of #${String(issue)}; add it to the plan or move it to GREEN`;
}

export function editedReason(id: number, editedAt: string, verdictAt: string): string {
  return `plan comment ${String(id)} was edited at ${editedAt}, after the approving verdict at ${verdictAt}`;
}

export function bodyWithIssue(issue: number, sha: string): string {
  return `Closes #${String(issue)}\n\nRED-SHA: ${sha}\n`;
}

export function listText(entries: readonly string[]): string {
  const lines = entries.map((entry, index) => {
    const comma = index === entries.length - 1 ? '' : ',';
    return `    "${entry}"${comma}`;
  });
  return `{\n  "include": [\n${lines.join('\n')}\n  ]\n}\n`;
}

export function verdictComment(options: VerdictOptions = {}): FakeComment {
  const verdict = options.verdict ?? 'APPROVED';
  const stage = options.stage ?? 'plan-review';
  return {
    id: options.id ?? 900,
    body: `VERDICT: ${verdict}\nROUND: 2\nstage=${stage} round=2 reviewer=valorkin/machine/slot model=claude-sonnet-5-5 sha=-\n\nChecked.`,
    author_association: options.association ?? 'MEMBER',
    created_at: options.createdAt ?? VERDICT_AT,
    updated_at: options.updatedAt ?? options.createdAt ?? VERDICT_AT,
  };
}

export function planReadyComment(
  paths: readonly string[] | undefined,
  options: CommentOptions = {},
): FakeComment {
  const block = paths === undefined ? '' : `\n\n<!-- red-files\n${paths.join('\n')}\n-->\n`;
  return {
    id: options.id ?? 100,
    body: `PLAN READY round=2 planner=valorkin/machine/slot model=claude-sonnet-5-5${block}`,
    author_association: options.association ?? 'MEMBER',
    created_at: options.createdAt ?? PLAN_AT,
    updated_at: options.updatedAt ?? options.createdAt ?? PLAN_AT,
  };
}

export function chatterComment(id: number): FakeComment {
  return {
    id,
    body: `CLAIM stage=red worker=x model=y lease-until=2026-12-10T04:00:00Z`,
    author_association: 'MEMBER',
    created_at: '2026-12-09T19:00:00Z',
    updated_at: '2026-12-09T19:00:00Z',
  };
}

export function pageNumberOf(path: string): number {
  const found = /[?&]page=(\d+)/u.exec(path);
  return found === null ? 1 : Number(found[1]);
}

export function readerOf(pages: (page: number) => unknown, calls: Call[] = []): GetJson {
  return async (origin, path, token) => {
    calls.push({ origin, path, token });
    return await Promise.resolve(ok(pages(pageNumberOf(path))));
  };
}

export function pagesOf(comments: readonly FakeComment[], size: number): (page: number) => unknown {
  return (page) => comments.slice((page - 1) * size, page * size);
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => {
      resolve();
    });
  });
}

function answer(
  comments: readonly FakeComment[],
  status: number,
  request: IncomingMessage,
  response: ServerResponse,
): void {
  request.resume();
  const url = new URL(request.url ?? '/', 'http://fake.invalid');
  const size = Number(url.searchParams.get('per_page') ?? '30');
  const page = Number(url.searchParams.get('page') ?? '1');
  const text =
    status === 200
      ? JSON.stringify(comments.slice((page - 1) * size, page * size))
      : '{"message":"boom"}';
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(text);
}

export async function startGithubFake(
  comments: readonly FakeComment[],
  options: FakeOptions = {},
): Promise<Fake> {
  const requests: Request[] = [];
  const server = createServer((request, response) => {
    requests.push({ path: request.url ?? '', authorization: request.headers.authorization });
    answer(comments, options.status ?? 200, request, response);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    requests,
    close: async () => {
      await closeServer(server);
    },
  };
}

function plainEnv(variables: Variables): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(cleanEnv()).filter(
      ([name]) => !name.startsWith('GITHUB_') && !name.startsWith('RED_SCOPE_'),
    ),
  );
  return { ...inherited, RED_SCOPE_BASE: 'main', ...variables };
}

export async function runRedScopeAsync(
  repo: Pick<Repo, 'cwd'>,
  args: readonly string[],
  variables: Variables = {},
): Promise<ProcessResult> {
  return await new Promise<ProcessResult>((resolve, reject) => {
    const child = spawn(execPath, [...NODE_ARGS, RED_SCOPE_SCRIPT, ...args], {
      cwd: repo.cwd,
      env: plainEnv(variables),
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => {
      stdout.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr.push(chunk);
    });
    child.on('error', reject);
    child.on('close', (status) => {
      const out = Buffer.concat(stdout).toString('utf8');
      resolve({ status, stdout: out, output: `${out}${Buffer.concat(stderr).toString('utf8')}` });
    });
  });
}

export function gateVariables(origin: string, body: string, overrides: Variables = {}): Variables {
  return {
    PR_BODY: body,
    GITHUB_TOKEN: TOKEN,
    GITHUB_REPOSITORY: REPOSITORY,
    GITHUB_API_URL: origin,
    GITHUB_HEAD_REF: `issue-${String(ISSUE)}`,
    ...overrides,
  };
}
