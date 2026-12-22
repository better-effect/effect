import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import path from 'node:path';
import { errorMessage } from '@better-effect/kernel/guards';
import { REPOSITORY_LOCAL_VARIABLES, realPath } from '@better-effect/tools-io';
import { GitError } from '@better-effect/zf-model';
import type { Command, Environment } from '@better-effect/zf-model';
import { GIT_NO_FSMONITOR, GIT_NO_HOOKS } from '@better-effect/zf-ports';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';

export const GIT_LIMIT_MS = 60_000;

export interface GitCall {
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Environment;
  readonly timeout?: number;
  readonly stdin?: string;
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

export function rawOf(exec: Exec, command: Command): GitRaw {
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
            timeout: call.timeout ?? GIT_LIMIT_MS,
          }),
        ),
      );
      if (result.kind === 'ok') return result.value;
      if (result.kind !== 'failure') return panic(causeOf(result));
      return ctx.fail(gitFailure(call.args, '', errorMessage(result.error)));
    });
}

const PIN_WORD = Object.freeze(/^--(git-dir|work-tree)=/u);

function realOr(target: string): string {
  const real = realPath(target);
  return real.kind === 'ok' ? real.value : path.resolve(target);
}

export function withoutModelCode(args: readonly string[]): readonly string[] {
  const pinned = args.findIndex((word) => !PIN_WORD.test(word));
  const at = pinned === -1 ? args.length : pinned;
  const missing = [GIT_NO_HOOKS, GIT_NO_FSMONITOR].flatMap((words) =>
    args.includes(words.at(-1) ?? '') ? [] : words,
  );
  return [...args.slice(0, at), ...missing, ...args.slice(at)];
}

export function guardedRaw(raw: GitRaw, mainClone: string): GitRaw {
  const main = realOr(mainClone);
  return (call) =>
    raw(
      call.cwd === undefined || realOr(call.cwd) === main
        ? call
        : { ...call, args: withoutModelCode(call.args) },
    );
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

export function trimmed(output: string): string {
  return output.trim();
}
