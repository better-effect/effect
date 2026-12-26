import { isDeepStrictEqual } from 'node:util';
import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type {
  ActsFor,
  Environment,
  GithubAppConfig,
  GithubConfig,
  TrackerError,
} from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { isMissing } from './airlocks/app-key.ts';
import { keyOfFile, keyOfText, keyPathOf } from './app-key.ts';
import { appLogin } from './app-login.ts';
import type { AppCheck, AppLogin, AppLoginInput } from './app-login.ts';
import { ghAuthToken } from './auth-token.ts';
import { loginLost } from './login-lost.ts';

export const TOKEN_MASK = '***';
export const LOGIN_LIMIT_MS = 20_000;
const REFUSED: Readonly<RegExp> = Object.freeze(/HTTP 401|Bad credentials/iu);
const DEFAULT_HOST = 'github.com';
const INTEGRATION: Readonly<RegExp> = Object.freeze(
  /Resource not accessible by integration|refusing to allow a GitHub App to/iu,
);
const UNSENT_TEXT =
  'gh: no GitHub token, so the call was not sent: connection refused by the login of the App';
const tokenShape = (): RegExp =>
  /\bgh[a-z]_[A-Za-z0-9_.-]{16,}|\bgithub_pat_[A-Za-z0-9_]{16,}|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/gu;

export interface GhLoginInput {
  readonly env: Environment;
  readonly exec: Exec;
  readonly forget: (variable: string) => void;
  readonly fallback?: () => Op<string, TrackerError>;
  readonly app?: {
    readonly call: AppLoginInput['call'];
    readonly home: string;
    readonly repositories: () => readonly string[];
  };
}

export interface GhLogin {
  readonly use: (config: GithubConfig | undefined) => void;
  readonly named: () => boolean;
  readonly inProcess: () => boolean;
  readonly writesInProcess: () => boolean;
  readonly token: () => Op<string, TrackerError>;
  readonly wrap: (inner: Exec) => Exec;
  readonly rotates: () => boolean;
  readonly asUser: (inner: Exec) => Exec;
  readonly actor: () => string | undefined;
  readonly actsFor: () => ActsFor;
  readonly appOff: () => string | undefined;
  readonly checkApp: (repository: string) => Op<AppCheck | undefined>;
}

export function refusedToApp(text: string): boolean {
  return INTEGRATION.test(text);
}

export function masked(text: string, token?: string): string {
  const plain =
    token === undefined || token === '' ? text : text.replaceAll(token, () => TOKEN_MASK);
  return plain.replace(tokenShape(), TOKEN_MASK);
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

function tokenless(error: TrackerError): ExecOutput {
  const stderr = error.class === 'outage' ? UNSENT_TEXT : `gh: ${error.message} (HTTP 401)`;
  return { code: 1, stdout: '', stderr };
}

function withToken(
  inner: Exec,
  call: ExecInput,
  token: () => Op<string, TrackerError>,
  refused: (token: string) => boolean,
): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('gh-as-login')(async (ctx) => {
    for (;;) {
      const read = await ctx.use(asResult(token()));
      if (read.kind === 'defect' || read.kind === 'aborted') return panic(causeOf(read));
      if (read.kind === 'failure') return tokenless(read.error);
      const output = await ctx.use(ranAs(inner, call, read.value));
      const { code, stderr } = output;
      const lostToken = code !== 0 && REFUSED.test(stderr) && !refusedToApp(stderr);
      if (!lostToken || !refused(read.value)) return output;
    }
  });
}

interface AppSide {
  readonly config: GithubAppConfig;
  readonly actsFor: ActsFor;
  readonly login: AppLogin | undefined;
  readonly off: string | undefined;
}

type KeySource =
  | { readonly kind: 'key'; readonly key: AppLoginInput['key'] }
  | { readonly kind: 'none'; readonly why: string };

function keySourceOf(input: GhLoginInput, config: GithubAppConfig): KeySource {
  const { privateKeyFile: file = '', privateKeyEnv: variable } = config;
  if (variable !== undefined) {
    const text = input.env[variable] ?? '';
    input.forget(variable);
    return text.trim() === ''
      ? { kind: 'none', why: `the variable ${variable} is empty` }
      : { kind: 'key', key: () => keyOfText(text) };
  }
  const { home = '', repositories = () => [] } = input.app ?? {};
  const missing = isMissing(keyPathOf({ file, home }));
  if (missing.kind === 'ok' && missing.value) {
    return { kind: 'none', why: 'no key file on this machine' };
  }
  return { kind: 'key', key: () => keyOfFile({ file, home, repositories: repositories() }) };
}

function appSide(input: GhLoginInput, config: GithubConfig | undefined): AppSide | undefined {
  if (config?.app === undefined || input.app === undefined) return undefined;
  const { app, actsFor = {} } = config;
  const source = keySourceOf(input, app);
  if (source.kind === 'none') {
    const off = `GitHub App: ${source.why}, the user token sends the calls`;
    return { config: app, actsFor, login: undefined, off };
  }
  const login = appLogin({ app, actsFor, key: source.key, call: input.app.call });
  return { config: app, actsFor, login, off: undefined };
}

function sameApp(side: AppSide | undefined, config: GithubConfig | undefined): boolean {
  if (side === undefined) return false;
  const { app, actsFor = {} } = config ?? {};
  return isDeepStrictEqual([side.config, side.actsFor], [app, actsFor]);
}

function checkedApp(side: AppSide | undefined, repository: string): Op<AppCheck | undefined> {
  return op('gh-login-app-check')(async (ctx) => {
    if (side?.off !== undefined) return { kind: 'unchecked', lines: [side.off] };
    return side?.login === undefined ? undefined : ctx.use(side.login.check(repository));
  });
}

export function ghLogin(input: GhLoginInput): GhLogin {
  const fallback = input.fallback ?? ghAuthToken(input.env);
  let source: GithubConfig | undefined;
  let app: AppSide | undefined;
  let actsFor: ActsFor = {};
  let kept = '';
  let http = false;
  let httpWrites = false;
  const userToken = (): Op<string, TrackerError> =>
    op<{ errors: TrackerError }>('gh-login')(async (ctx) => {
      if (source === undefined) return ctx.use(fallback());
      if (kept === '' && source.tokenEnv === undefined) {
        kept = await ctx.use(readFromGh(input.exec, source));
      }
      return kept === '' ? ctx.fail(loginLost(sourceText(source))) : kept;
    });
  const asUser: GhLogin['asUser'] = (inner) => (call) => {
    if (source === undefined || call.command !== 'gh') return inner(call);
    return withToken(inner, call, userToken, () => {
      if (source?.tokenEnv === undefined) kept = '';
      return false;
    });
  };
  const useUser = (next: GithubConfig | undefined): void => {
    const variable = next?.tokenEnv;
    if (variable !== undefined && variable === source?.tokenEnv) return;
    source = next;
    kept = variable === undefined ? '' : (input.env[variable] ?? '').trim();
    if (variable !== undefined) input.forget(variable);
  };
  return {
    use: (config) => {
      http = config?.client === 'http';
      httpWrites = config?.writes === 'http';
      actsFor = config?.actsFor ?? {};
      if (!sameApp(app, config)) app = appSide(input, config);
      useUser(sourceOf(config));
    },
    named: () => app?.login !== undefined || source !== undefined,
    inProcess: () => http,
    writesInProcess: () => httpWrites,
    rotates: () => app?.login !== undefined,
    token: () => app?.login?.token() ?? userToken(),
    actor: () => app?.login?.actor(),
    actsFor: () => actsFor,
    appOff: () => app?.off,
    checkApp: (repository) => checkedApp(app, repository),
    asUser,
    wrap: (inner) => (call) => {
      const login = app?.login;
      if (login === undefined) return asUser(inner)(call);
      if (call.command !== 'gh') return inner(call);
      let tries = 0;
      return withToken(inner, call, login.token, (token) => {
        login.drop(token);
        tries += 1;
        return tries === 1;
      });
    },
  };
}
