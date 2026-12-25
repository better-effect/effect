import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError, TrackerError } from '@better-effect/zf-model';
import type { Environment, GithubConfig } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { ghAuthToken } from './auth-token.ts';

export const TOKEN_MASK = '***';
export const LOGIN_LIMIT_MS = 20_000;
const REFUSED: Readonly<RegExp> = Object.freeze(/HTTP 401|Bad credentials/iu);
const DEFAULT_HOST = 'github.com';
const tokenShape = (): RegExp => /\b(?:gh[a-z]_|github_pat_)[A-Za-z0-9_]{16,}/gu;

export interface GhLoginInput {
  readonly env: Environment;
  readonly exec: Exec;
  readonly forget: (variable: string) => void;
  readonly fallback?: () => Op<string, TrackerError>;
}

export interface GhLogin {
  readonly use: (config: GithubConfig | undefined) => void;
  readonly named: () => boolean;
  readonly inProcess: () => boolean;
  readonly token: () => Op<string, TrackerError>;
  readonly wrap: (inner: Exec) => Exec;
}

export function masked(text: string, token?: string): string {
  const plain =
    token === undefined || token === '' ? text : text.replaceAll(token, () => TOKEN_MASK);
  return plain.replace(tokenShape(), TOKEN_MASK);
}

function lost(why: string): TrackerError {
  return new TrackerError({
    message: `no GitHub token: ${why}`,
    class: 'credentials-lost',
    status: undefined,
    write: false,
  });
}

function sourceText(config: GithubConfig): string {
  const { host = DEFAULT_HOST, user, tokenEnv } = config;
  if (tokenEnv !== undefined) return `the variable ${tokenEnv} is empty`;
  return `gh has no login ${user === undefined ? '' : `${user} `}on ${host}`;
}

function readFromGh(exec: Exec, config: GithubConfig): Op<string> {
  const { host = DEFAULT_HOST, user } = config;
  const named = user === undefined ? [] : ['--user', user];
  return op('gh-login-token')(async (ctx) => {
    const read = await ctx.use(
      asResult(
        exec({
          command: 'gh',
          args: ['auth', 'token', '--hostname', host, ...named],
          env: { GH_TOKEN: undefined, GITHUB_TOKEN: undefined },
          timeout: LOGIN_LIMIT_MS,
        }),
      ),
    );
    if (read.kind === 'defect' || read.kind === 'aborted') return panic(causeOf(read));
    return read.kind === 'ok' && read.value.code === 0 ? read.value.stdout.trim() : '';
  });
}

function cleaned(output: ExecOutput, token: string): ExecOutput {
  if (output.code === 0) return output;
  return {
    ...output,
    stdout: masked(output.stdout, token),
    stderr: masked(output.stderr, token),
  };
}

function cleanError(error: ExecError, token: string): ExecError {
  return new ExecError({
    message: masked(error.message, token),
    command: error.command,
    reason: error.reason,
  });
}

function ranAs(inner: Exec, call: ExecInput, token: string): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('gh-with-token')(async (ctx) => {
    const env = { ...call.env, GH_TOKEN: token, GITHUB_TOKEN: undefined };
    const done = await ctx.use(asResult(inner({ ...call, env })));
    if (done.kind === 'defect' || done.kind === 'aborted') return panic(causeOf(done));
    return done.kind === 'failure'
      ? ctx.fail(cleanError(done.error, token))
      : cleaned(done.value, token);
  });
}

function sourceOf(config: GithubConfig | undefined): GithubConfig | undefined {
  if (config === undefined) return undefined;
  const { host, user, tokenEnv } = config;
  return (host ?? user ?? tokenEnv) === undefined ? undefined : config;
}

export function ghLogin(input: GhLoginInput): GhLogin {
  const fallback = input.fallback ?? ghAuthToken(input.env);
  let source: GithubConfig | undefined;
  let kept = '';
  let http = false;
  const token = (): Op<string, TrackerError> =>
    op<{ errors: TrackerError }>('gh-login')(async (ctx) => {
      if (source === undefined) return ctx.use(fallback());
      if (kept === '' && source.tokenEnv === undefined) {
        kept = await ctx.use(readFromGh(input.exec, source));
      }
      return kept === '' ? ctx.fail(lost(sourceText(source))) : kept;
    });
  return {
    use: (config) => {
      http = config?.client === 'http';
      const next = sourceOf(config);
      const variable = next?.tokenEnv;
      if (variable !== undefined && variable === source?.tokenEnv) return;
      source = next;
      kept = variable === undefined ? '' : (input.env[variable] ?? '').trim();
      if (variable !== undefined) input.forget(variable);
    },
    named: () => source !== undefined,
    inProcess: () => http,
    token,
    wrap: (inner) => (call) => {
      if (source === undefined || call.command !== 'gh') return inner(call);
      return op<{ errors: ExecError }>('gh-as-login')(async (ctx) => {
        const read = await ctx.use(asResult(token()));
        if (read.kind === 'defect' || read.kind === 'aborted') return panic(causeOf(read));
        if (read.kind === 'failure') {
          return { code: 1, stdout: '', stderr: `gh: ${read.error.message} (HTTP 401)` };
        }
        const output = await ctx.use(ranAs(inner, call, read.value));
        const refused = output.code !== 0 && REFUSED.test(output.stderr);
        if (refused && source?.tokenEnv === undefined) kept = '';
        return output;
      });
    },
  };
}
