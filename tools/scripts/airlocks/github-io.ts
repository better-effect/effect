import type { Result } from '@better-effect/core';
import type { ScriptIoError } from '../script-io-error.ts';

export const GITHUB_TIMEOUT_MS = 30_000;

export async function getJson(
  origin: string,
  path: string,
  token: string,
  timeoutMs?: number,
): Promise<Result<unknown, ScriptIoError>> {
  return await Promise.reject(notImplemented(origin, path, token, timeoutMs));
}
