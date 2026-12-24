import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { ticksStartOf } from '../pid-text.ts';

export const PS_START_LIMIT_MS = 2000;
export const PROC_ROOT = '/proc';

const BOOT_ID_PATH: readonly string[] = Object.freeze(['sys', 'kernel', 'random', 'boot_id']);

function readOf(file: string): SyncResult<string, never> {
  return settleSync((): string => readFileSync(file, 'utf8'));
}

function psStartOf(pid: number, limitMs: number): SyncResult<string | undefined, never> {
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

export function processStartOf(
  pid: number,
  limitMs: number = PS_START_LIMIT_MS,
  procRoot: string = PROC_ROOT,
): SyncResult<string | undefined, never> {
  const stat = readOf(path.join(procRoot, String(pid), 'stat'));
  if (stat.kind === 'ok') {
    const boot = readOf(path.join(procRoot, ...BOOT_ID_PATH));
    return settleSync((): string | undefined =>
      ticksStartOf(stat.value, boot.kind === 'ok' ? boot.value : undefined),
    );
  }
  const hasProc = settleSync((): boolean => existsSync(path.join(procRoot, 'self', 'stat')));
  if (hasProc.kind === 'ok' && hasProc.value) return settleSync((): undefined => undefined);
  return psStartOf(pid, limitMs);
}
