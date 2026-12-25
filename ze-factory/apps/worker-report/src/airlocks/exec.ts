import { execFile } from 'node:child_process';
import { ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { GitAnswer } from '../model.ts';

export const EXEC_OUTPUT_LIMIT = 67_108_864;
export const EXEC_LIMIT_MS = 60_000;

export async function execAnswer(
  command: string,
  args: readonly string[],
  directory?: string,
  environment?: Readonly<Record<string, string | undefined>>,
  limit = EXEC_LIMIT_MS,
): Promise<Result<GitAnswer, never>> {
  return new Promise((resolve) => {
    const child = execFile(
      command,
      [...args],
      {
        encoding: 'utf8',
        maxBuffer: EXEC_OUTPUT_LIMIT,
        timeout: limit,
        killSignal: 'SIGKILL',
        ...(directory === undefined ? {} : { cwd: directory }),
        ...(environment === undefined ? {} : { env: { ...environment } }),
      },
      (error, stdout) => {
        resolve(ok({ failed: error !== null, stdout }));
      },
    );
    child.stdin?.end();
  });
}
