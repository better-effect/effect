import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { arch, platform, tmpdir } from 'node:os';
import path from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import { SetupError } from '../errors.ts';
import { withoutJsoncExtras } from '../setup-jsonc.ts';

export const COMMAND_OUTPUT_LIMIT = 67_108_864;
export const NOT_FOUND_STATUS = 127;

type Answer<A> = SyncResult<A, SetupError>;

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

function attempt<A>(call: () => A): Answer<A> {
  return airlockSync(call, (thrown) => new SetupError({ message: errorMessage(thrown), code: 1 }));
}

function statOf(target: string): ReturnType<typeof statSync> {
  return statSync(target, { throwIfNoEntry: false });
}

export function isFile(target: string): boolean {
  const found = attempt(() => statOf(target)?.isFile() === true);
  return found.kind === 'ok' && found.value;
}

export function isFolder(target: string): boolean {
  const found = attempt(() => statOf(target)?.isDirectory() === true);
  return found.kind === 'ok' && found.value;
}

export function isExecutable(target: string): boolean {
  const found = attempt(() => {
    accessSync(target, constants.X_OK);
    return statOf(target)?.isFile() === true;
  });
  return found.kind === 'ok' && found.value;
}

export function onPath(command: string, searchPath: string): boolean {
  return searchPath
    .split(path.delimiter)
    .some((folder) => folder !== '' && isExecutable(path.join(folder, command)));
}

export function readText(file: string): Answer<string> {
  return attempt(() => readFileSync(file, 'utf8'));
}

export function makeFolder(folder: string, mode?: number): Answer<void> {
  return attempt(() => {
    mkdirSync(folder, { recursive: true });
    if (mode !== undefined) chmodSync(folder, mode);
  });
}

export function writeText(file: string, content: string, mode?: number): Answer<void> {
  return attempt(() => {
    mkdirSync(path.dirname(file), { recursive: true });
    const next = `${file}.tmp-otel`;
    writeFileSync(next, content, mode === undefined ? {} : { mode });
    if (mode !== undefined) chmodSync(next, mode);
    renameSync(next, file);
  });
}

export function copyFile(from: string, to: string, mode?: number): Answer<void> {
  return attempt(() => {
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
    if (mode !== undefined) chmodSync(to, mode);
  });
}

export function removePath(target: string): Answer<void> {
  return attempt(() => {
    rmSync(target, { recursive: true, force: true });
  });
}

export function tempFolder(prefix: string): Answer<string> {
  return attempt(() => mkdtempSync(path.join(tmpdir(), prefix)));
}

export function sha256Of(file: string): Answer<string> {
  return attempt(() => createHash('sha256').update(readFileSync(file)).digest('hex'));
}

export function run(command: string, args: readonly string[]): Ran {
  const ran = attempt(() =>
    spawnSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: COMMAND_OUTPUT_LIMIT,
    }),
  );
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
  const uid = attempt(() => process.getuid?.() ?? 0);
  return {
    os: platform(),
    cpu: arch(),
    uid: uid.kind === 'ok' ? uid.value : 0,
  };
}

export function parseSettingsText(text: string, file: string): Answer<unknown> {
  return airlockSync(
    (): unknown => JSON.parse(text),
    (thrown) => new SetupError({ message: `${file}: ${errorMessage(thrown)}`, code: 1 }),
  );
}

export type Settings = Record<string, unknown>;

export interface Platform {
  readonly os: 'darwin' | 'linux';
  readonly cpu: 'arm64' | 'amd64';
  readonly uid: number;
}

export function textIfAny(file: string): string | undefined {
  if (!isFile(file)) return undefined;
  const text = readText(file);
  return text.kind === 'ok' ? text.value : undefined;
}

function tailOf(file: string, limit: number): string {
  const descriptor = openSync(file, 'r');
  try {
    const { size } = fstatSync(descriptor);
    const length = Math.min(size, limit);
    const buffer = Buffer.alloc(length);
    const count = readSync(descriptor, buffer, 0, length, size - length);
    return buffer.toString('utf8', 0, count);
  } finally {
    closeSync(descriptor);
  }
}

export function tailIfAny(file: string, limit: number): string | undefined {
  if (!isFile(file)) return undefined;
  const text = attempt(() => tailOf(file, limit));
  return text.kind === 'ok' ? text.value : undefined;
}

export function parseSettings(file: string, text: string | undefined): Answer<Settings> {
  if (text === undefined || text.trim() === '') return { kind: 'ok', value: {} };
  const parsed = parseSettingsText(withoutJsoncExtras(text), file);
  if (parsed.kind !== 'ok') return parsed;
  return isRecord(parsed.value)
    ? { kind: 'ok', value: parsed.value }
    : {
        kind: 'failure',
        error: new SetupError({ message: `${file} is not a JSON object`, code: 1 }),
      };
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
