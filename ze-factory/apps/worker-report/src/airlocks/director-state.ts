import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';

export const STATE_FILE = 'state.json';
export const LOCK_FILE = 'director.lock';
export const PID_TEXT = Object.freeze(/^\d+$/u);

export interface DirectorFiles {
  readonly state: string | undefined;
  readonly lockPid: number | undefined;
  readonly lockAlive: boolean;
}

export const readDirectorFiles = (home: string): SyncResult<DirectorFiles, WorkerReportError> =>
  airlockSync((): DirectorFiles => {
    const textOf = (name: string): string | undefined => {
      const file = join(home, name);
      return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
    };
    const aliveOf = (pid: number): boolean =>
      spawnSync('ps', ['-p', String(pid), '-o', 'pid='], { stdio: 'ignore' }).status === 0;
    const lock = textOf(LOCK_FILE)?.trim();
    const lockPid = lock !== undefined && PID_TEXT.test(lock) ? Number(lock) : undefined;
    return {
      state: textOf(STATE_FILE),
      lockPid,
      lockAlive: lockPid !== undefined && aliveOf(lockPid),
    };
  }, failureOf);
