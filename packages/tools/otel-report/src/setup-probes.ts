import path from 'node:path';
import type { SpawnSyncReturns } from 'node:child_process';
import type { Answer, FileState } from './airlocks/setup-system.ts';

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

export function fileIs(found: Answer<FileState>, state: FileState): boolean {
  return found.kind === 'ok' && found.value === state;
}

export function holds(found: Answer<boolean>): boolean {
  return found.kind === 'ok' && found.value;
}

export function valueOf<A>(found: Answer<A>): A | undefined {
  return found.kind === 'ok' ? found.value : undefined;
}

export function ranOf(ran: Answer<SpawnSyncReturns<string>>): Ran {
  if (ran.kind !== 'ok') {
    return {
      status: NOT_FOUND_STATUS,
      stdout: '',
      stderr: ran.kind === 'failure' ? ran.error.message : '',
    };
  }
  const { status, stdout, stderr } = ran.value;
  return { status: status ?? NOT_FOUND_STATUS, stdout, stderr };
}

export function opencodeCandidates(folder: string): readonly string[] {
  return [path.join(folder, 'opencode.jsonc'), path.join(folder, 'opencode.json')];
}

export function cpuOf(cpu: string): Platform['cpu'] | undefined {
  if (cpu === 'arm64') return 'arm64';
  return cpu === 'x64' ? 'amd64' : undefined;
}
