import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { settleSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';

export const GIT_OUTPUT_LIMIT: number = 256 * 1024 * 1024;

export interface GitCall {
  readonly args: readonly string[];
  readonly input?: string;
  readonly env?: NodeJS.ProcessEnv;
}

export function gitBytes({ args, input, env }: GitCall): SyncResult<Buffer, never> {
  return settleSync(() =>
    execFileSync('git', args, { input, env, maxBuffer: GIT_OUTPUT_LIMIT, stdio: 'pipe' }),
  );
}

export function realFolder(folder: string): SyncResult<string, never> {
  return settleSync(() => realpathSync(folder));
}
