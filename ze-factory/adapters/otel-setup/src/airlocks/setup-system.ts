import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { arch, platform, tmpdir } from 'node:os';
import path from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { SetupError, withoutJsoncExtras } from '@better-effect/zf-harness-contract/otel';
import type { FileState, Settings, SetupSystem } from '@better-effect/zf-harness-contract/otel';
import { setupErrorOf } from '../errors.ts';
import { cpuOf } from '../setup-probes.ts';
import type { Platform } from '../setup-probes.ts';

type Answer<A> = SyncResult<A, SetupError>;

export const COMMAND_OUTPUT_LIMIT = 67_108_864;
export const NOT_FOUND_STATUS = 127;

export function fileState(target: string): Answer<FileState> {
  return airlockSync(() => {
    const found = statSync(target, { throwIfNoEntry: false });
    if (found === undefined) return 'missing';
    if (found.isFile()) return 'file';
    return found.isDirectory() ? 'folder' : 'other';
  }, setupErrorOf);
}

export function executableState(target: string): Answer<boolean> {
  return airlockSync(() => {
    accessSync(target, constants.X_OK);
    return statSync(target, { throwIfNoEntry: false })?.isFile() === true;
  }, setupErrorOf);
}

export function spawnCommand(
  command: string,
  args: readonly string[],
): Answer<SpawnSyncReturns<string>> {
  return airlockSync(
    () =>
      spawnSync(command, args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: COMMAND_OUTPUT_LIMIT,
      }),
    setupErrorOf,
  );
}

export function effectiveUser(): Answer<number> {
  return airlockSync(() => process.getuid?.() ?? 0, setupErrorOf);
}

export function readText(file: string): Answer<string> {
  return airlockSync(() => readFileSync(file, 'utf8'), setupErrorOf);
}

export function realPath(target: string): Answer<string> {
  return airlockSync(() => realpathSync(target), setupErrorOf);
}

export function makeFolder(folder: string, mode?: number): Answer<void> {
  return airlockSync(() => {
    mkdirSync(folder, { recursive: true });
    if (mode !== undefined) chmodSync(folder, mode);
  }, setupErrorOf);
}

export function replaceText(file: string, content: string, mode?: number): Answer<void> {
  return airlockSync(() => {
    const found = statSync(file, { throwIfNoEntry: false });
    const kept = mode ?? (found === undefined ? undefined : found.mode & 0o7777);
    mkdirSync(path.dirname(file), { recursive: true });
    const next = `${file}.tmp-otel`;
    writeFileSync(next, content, kept === undefined ? {} : { mode: kept });
    if (kept !== undefined) chmodSync(next, kept);
    renameSync(next, file);
  }, setupErrorOf);
}

export function writeText(file: string, content: string, mode?: number): Answer<void> {
  const target = airlockSync(
    () =>
      lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() === true
        ? realpathSync(file)
        : file,
    setupErrorOf,
  );
  return target.kind === 'ok' ? replaceText(target.value, content, mode) : target;
}

export function rotateLog(file: string, limit: number): Answer<boolean> {
  return airlockSync(() => {
    const found = statSync(file, { throwIfNoEntry: false });
    if (found?.isFile() !== true || found.size <= limit) return false;
    renameSync(file, `${file}.1`);
    return true;
  }, setupErrorOf);
}

export function copyFile(from: string, to: string, mode?: number): Answer<void> {
  return airlockSync(() => {
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
    if (mode !== undefined) chmodSync(to, mode);
  }, setupErrorOf);
}

export function removePath(target: string): Answer<void> {
  return airlockSync(() => {
    rmSync(target, { recursive: true, force: true });
  }, setupErrorOf);
}

export function tempFolder(prefix: string): Answer<string> {
  return airlockSync(() => mkdtempSync(path.join(tmpdir(), prefix)), setupErrorOf);
}

export function sha256Of(file: string): Answer<string> {
  return airlockSync(
    () => createHash('sha256').update(readFileSync(file)).digest('hex'),
    setupErrorOf,
  );
}

export function parseSettingsText(text: string, file: string): Answer<unknown> {
  return airlockSync(
    (): unknown => JSON.parse(text),
    () => new SetupError({ message: `${file} is not valid JSON`, code: 1 }),
  );
}

export function readTail(file: string, limit: number): Answer<string | undefined> {
  return airlockSync(() => {
    if (statSync(file, { throwIfNoEntry: false })?.isFile() !== true) return undefined;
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
  }, setupErrorOf);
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

export function platformOf(): Answer<Platform> {
  const uid = effectiveUser();
  const system = platform();
  const os = system === 'darwin' || system === 'linux' ? system : undefined;
  const cpu = cpuOf(arch());
  const refused = (message: string): Answer<Platform> => ({
    kind: 'failure',
    error: new SetupError({ message, code: 2 }),
  });
  if (os === undefined) return refused(`unsupported OS: ${system}`);
  if (cpu === undefined) return refused(`unsupported CPU: ${arch()}`);
  return { kind: 'ok', value: { os, cpu, uid: uid.kind === 'ok' ? uid.value : 0 } };
}

export const SETUP_SYSTEM: SetupSystem = Object.freeze({
  fileState,
  executableState,
  readText,
  realPath,
  writeText,
  removePath,
  parseSettings,
});

export const PROFILE_SYSTEM: SetupSystem = Object.freeze({
  ...SETUP_SYSTEM,
  writeText: replaceText,
});
