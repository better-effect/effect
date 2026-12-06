import type { Result } from '@better-effect/core';
import type { ScriptIoError } from './script-io-error.ts';

export type Environment = Readonly<Record<string, string | undefined>>;

export interface PushedRef {
  readonly localRef: string;
  readonly localSha: string;
  readonly remoteRef: string;
  readonly remoteSha: string;
}

export type BaseResult =
  | { readonly ok: true; readonly base: string }
  | { readonly ok: false; readonly reason: string };

export interface Tools {
  readonly run: (
    command: string,
    args: readonly string[],
    cwd: string,
  ) => Promise<Result<number, ScriptIoError>>;
}

export function parsePushedRefs(text: string): readonly PushedRef[] {
  throw notImplemented(text);
}

export function isNothingToCheck(refs: readonly PushedRef[]): boolean {
  throw notImplemented(refs);
}

export async function resolveBase(root: string, env: Environment): Promise<BaseResult> {
  return await Promise.reject(notImplemented(root, env));
}

export function defaultTools(): Tools {
  throw notImplemented();
}

export async function main(
  args: readonly string[],
  root: string,
  tools: Tools,
  env: Environment,
  stdin: string,
): Promise<number> {
  return await Promise.reject(notImplemented(args, root, tools, env, stdin));
}
