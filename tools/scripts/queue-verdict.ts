import type { Result } from '@better-effect/core';
import type { ScriptIoError } from './script-io-error.ts';

export const VERDICT_CONTEXT = 'review/verdict';
export const GITHUB_API_ORIGIN = 'https://api.github.com';
export const EXIT_PASS = 0;
export const EXIT_MISSING = 1;
export const EXIT_UNREADABLE = 2;

export interface QueueEnvironment {
  readonly repository: string;
  readonly token: string;
  readonly baseSha: string;
  readonly headSha: string;
}

export interface QueueSources {
  readonly subjects: readonly string[];
  readonly getJson: (
    origin: string,
    path: string,
    token: string,
  ) => Promise<Result<unknown, ScriptIoError>>;
}

export function prNumberOf(subject: string): number | undefined {
  throw notImplemented(subject);
}

export async function main(
  env: Readonly<Record<string, string | undefined>>,
  sources: QueueSources,
  report: (line: string) => void,
): Promise<number> {
  return await Promise.reject(notImplemented(env, sources, report));
}

export async function defaultSources(root: string): Promise<QueueSources> {
  return await Promise.reject(notImplemented(root));
}
