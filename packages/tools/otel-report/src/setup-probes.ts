import { arch, platform } from 'node:os';
import path from 'node:path';
import {
  executableState,
  fileState,
  readText,
  spawnCommand,
  effectiveUser,
} from './airlocks/setup-system.ts';
import type { Answer } from './airlocks/setup-system.ts';
import { SetupError } from './errors.ts';

export const NOT_FOUND_STATUS = 127;

export interface Ran {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface Machine {
  readonly os: string;
  readonly cpu: string;
  readonly uid: number;
}

export interface Platform {
  readonly os: 'darwin' | 'linux';
  readonly cpu: 'arm64' | 'amd64';
  readonly uid: number;
}

export function isFile(target: string): boolean {
  const found = fileState(target);
  return found.kind === 'ok' && found.value === 'file';
}

export function isFolder(target: string): boolean {
  const found = fileState(target);
  return found.kind === 'ok' && found.value === 'folder';
}

export function isExecutable(target: string): boolean {
  const found = executableState(target);
  return found.kind === 'ok' && found.value;
}

export function onPath(command: string, searchPath: string): boolean {
  return searchPath
    .split(path.delimiter)
    .some((folder) => folder !== '' && isExecutable(path.join(folder, command)));
}

export function run(command: string, args: readonly string[]): Ran {
  const ran = spawnCommand(command, args);
  if (ran.kind !== 'ok')
    return {
      status: NOT_FOUND_STATUS,
      stdout: '',
      stderr: ran.kind === 'failure' ? ran.error.message : '',
    };
  const { status, stdout, stderr } = ran.value;
  return { status: status ?? NOT_FOUND_STATUS, stdout, stderr };
}

export function machine(): Machine {
  const uid = effectiveUser();
  return {
    os: platform(),
    cpu: arch(),
    uid: uid.kind === 'ok' ? uid.value : 0,
  };
}

export function textIfAny(file: string): string | undefined {
  if (!isFile(file)) return undefined;
  const text = readText(file);
  return text.kind === 'ok' ? text.value : undefined;
}

export function opencodeCandidates(folder: string): readonly string[] {
  return [path.join(folder, 'opencode.jsonc'), path.join(folder, 'opencode.json')];
}

export function firstFile(candidates: readonly string[]): string {
  return candidates.find((file) => isFile(file)) ?? candidates[0] ?? '';
}

export function isInstalled(command: string, folder: string, searchPath: string): boolean {
  return onPath(command, searchPath) || isFolder(folder);
}

export function succeeds(command: string, args: readonly string[]): boolean {
  return run(command, args).status === 0;
}

function cpuOf(cpu: string): Platform['cpu'] | undefined {
  if (cpu === 'arm64') return 'arm64';
  return cpu === 'x64' ? 'amd64' : undefined;
}

function usageFailure(message: string): Answer<never> {
  return { kind: 'failure', error: new SetupError({ message, code: 2 }) };
}

export function platformOf(): Answer<Platform> {
  const found = machine();
  const os = found.os === 'darwin' || found.os === 'linux' ? found.os : undefined;
  const cpu = cpuOf(found.cpu);
  if (os === undefined) return usageFailure(`unsupported OS: ${found.os}`);
  if (cpu === undefined) return usageFailure(`unsupported CPU: ${found.cpu}`);
  return { kind: 'ok', value: { os, cpu, uid: found.uid } };
}
