import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { REPOSITORY_LOCAL_VARIABLES } from '@better-effect/tools-io';
import { GitError } from '@better-effect/zf-model';
import type { Command, Environment } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { hardenedEnvironment, networkWordsOf, withHardenedWords } from './git-hardened.ts';
import type { NetworkWords } from './git-hardened.ts';

export const GIT_LIMIT_MS = 60_000;
export const TIMED_OUT = 'timed out';

export interface GitCall {
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Environment;
  readonly timeout?: number;
  readonly stdin?: string;
  readonly network?: NetworkWords;
}

export type GitRaw = (call: GitCall) => Op<ExecOutput, GitError>;
export type GitOut = (call: GitCall) => Op<string, GitError>;

const LOCAL_ENVIRONMENT: Environment = Object.freeze(
  Object.fromEntries(REPOSITORY_LOCAL_VARIABLES.map((name) => [name, undefined])),
);

export function gitFailure(args: readonly string[], stderr: string, fallback: string): GitError {
  const line = stderr.trim().split('\n')[0] ?? '';
  const message = `git ${args.join(' ')}: ${line === '' ? fallback : line}`;
  return new GitError({ message, args, stderr });
}

export function rawOf(exec: Exec, command: Command, callMs: number = GIT_LIMIT_MS): GitRaw {
  const [program = '', ...fixed] = command;
  return (call) =>
    op<{ errors: GitError }>('git-call')(async (ctx) => {
      const args = [...fixed, ...call.args];
      const result = await ctx.use(
        asResult(
          exec({
            command: program,
            args,
            ...(call.cwd === undefined ? {} : { cwd: call.cwd }),
            ...(call.stdin === undefined ? {} : { stdin: call.stdin }),
            env: { ...LOCAL_ENVIRONMENT, ...call.env },
            timeout: call.timeout ?? callMs,
          }),
        ),
      );
      if (result.kind === 'ok') return result.value;
      if (result.kind !== 'failure') return panic(causeOf(result));
      const cause = errorMessage(result.error);
      const text = result.error.reason === 'timeout' ? `${TIMED_OUT}: ${cause}` : cause;
      return ctx.fail(gitFailure(call.args, '', text));
    });
}

export const CALLER_NAMES: readonly string[] = Object.freeze([
  'GIT_INDEX_FILE',
  'GIT_ATTR_NOSYSTEM',
  'NX_CACHE_DIRECTORY',
]);

function callerEnvironment(env: Environment | undefined): Environment {
  return Object.fromEntries(
    CALLER_NAMES.flatMap((name) => {
      const value = env?.[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );
}

export function hardenedRaw(raw: GitRaw, base: Environment): GitRaw {
  return (call) =>
    raw({
      ...call,
      args: withHardenedWords(call.args, networkWordsOf(call.network, call.args)),
      env: { ...hardenedEnvironment(base, call.network), ...callerEnvironment(call.env) },
    });
}

export function checkedOf(raw: GitRaw): GitOut {
  return (call) =>
    op<{ errors: GitError }>('git-checked')(async (ctx) => {
      const output = await ctx.use(raw(call));
      return output.code === 0
        ? output.stdout
        : ctx.fail(gitFailure(call.args, output.stderr, `exit ${String(output.code)}`));
    });
}

export function optionalOf(
  raw: GitRaw,
  missing: (output: ExecOutput) => boolean,
): (call: GitCall) => Op<string | undefined, GitError> {
  return (call: GitCall): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-optional')(async (ctx) => {
      const output = await ctx.use(raw(call));
      if (output.code === 0) return output.stdout;
      return missing(output)
        ? undefined
        : ctx.fail(gitFailure(call.args, output.stderr, `exit ${String(output.code)}`));
    });
}

export function settled<A>(result: SyncResult<A, GitError>): Op<A, GitError> {
  return async () => Promise.resolve(result);
}

export function trimmed(output: string): string {
  return output.trim();
}
