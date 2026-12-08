import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { airlock, airlockSync, run } from '@better-effect/core';
import type { Airlock, Result, SyncResult } from '@better-effect/core';
import { TreeError } from '../export-drift-error.ts';
import { valueOrThrow } from './unwrap-edge.ts';

export const GIT_OUTPUT_LIMIT: number = 256 * 1024 * 1024;

export interface GitCall {
  readonly args: readonly string[];
  readonly input?: string;
  readonly env?: NodeJS.ProcessEnv;
}

export function gitBytes({ args, input, env }: GitCall): SyncResult<Buffer, never> {
  return airlockSync<Buffer, never>(
    () => execFileSync('git', args, { input, env, maxBuffer: GIT_OUTPUT_LIMIT, stdio: 'pipe' }),
    () => undefined,
  );
}

export function realFolder(folder: string): SyncResult<string, never> {
  return airlockSync<string, never>(
    () => realpathSync(folder),
    () => undefined,
  );
}

const treeDoor: Airlock<TreeError> = airlock({
  classify: (thrown) =>
    thrown instanceof TreeError
      ? thrown
      : valueOrThrow<never, never>({ kind: 'defect', defect: thrown }),
  retryOnError: false,
});

export async function treeFailures<A>(call: () => A): Promise<Result<A, TreeError>> {
  return await run(treeDoor(call));
}
