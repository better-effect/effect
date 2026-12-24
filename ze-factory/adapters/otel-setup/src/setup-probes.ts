import type { SpawnSyncReturns } from 'node:child_process';
import type { SyncResult } from '@better-effect/kernel';
import type { SetupError } from './errors.ts';

export const NOT_FOUND_STATUS = 127;

export interface Ran {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface Platform {
  readonly os: 'darwin' | 'linux';
  readonly cpu: 'arm64' | 'amd64';
  readonly uid: number;
}

export function ranOf(ran: SyncResult<SpawnSyncReturns<string>, SetupError>): Ran {
  if (ran.kind !== 'ok') {
    return {
      status: NOT_FOUND_STATUS,
      stdout: '',
      stderr: ran.kind === 'failure' ? ran.error.message : '',
    };
  }
  const { status, stdout, stderr } = ran.value;
  return {
    status: status ?? NOT_FOUND_STATUS,
    stdout: typeof stdout === 'string' ? stdout : '',
    stderr: typeof stderr === 'string' ? stderr : '',
  };
}

export function cpuOf(cpu: string): Platform['cpu'] | undefined {
  if (cpu === 'arm64') return 'arm64';
  return cpu === 'x64' ? 'amd64' : undefined;
}
