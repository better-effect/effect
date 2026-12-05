/* eslint-disable @better-effect/no-generic-error, @typescript-eslint/no-unused-vars -- RED stub: GREEN replaces every body (docs/process.md, RED scope) */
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

export function parsePushedRefs(_text: string): readonly PushedRef[] {
  throw new Error('not implemented');
}

export function isNothingToCheck(_refs: readonly PushedRef[]): boolean {
  throw new Error('not implemented');
}

export function resolveBase(_root: string, _env: Environment): Promise<BaseResult> {
  throw new Error('not implemented');
}

export function defaultTools(): Tools {
  throw new Error('not implemented');
}

export function main(
  _args: readonly string[],
  _root: string,
  _tools: Tools,
  _env: Environment,
  _stdin: string,
): Promise<number> {
  throw new Error('not implemented');
}
