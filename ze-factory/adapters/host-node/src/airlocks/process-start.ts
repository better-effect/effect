import { spawnSync } from 'node:child_process';
import { settleSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';

export const PS_START_LIMIT_MS = 2000;

export function processStartOf(
  pid: number,
  limitMs: number = PS_START_LIMIT_MS,
): SyncResult<string | undefined, never> {
  return settleSync((): string | undefined => {
    const asked = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      timeout: limitMs,
    });
    if (asked.error !== undefined || asked.status !== 0) return undefined;
    const text = asked.stdout.trim();
    return text === '' ? undefined : text;
  });
}
