import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { airlockSync, ok } from '@better-effect/core';
import type { Result, SyncResult } from '@better-effect/core';
import { ScriptIoError } from '../script-io-error.ts';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';

export interface RunCommandOptions {
  readonly cwd?: string;
}

export const MISSING_CODE = 'ENOENT';
export const NOT_DIRECTORY_CODE = 'ENOTDIR';

const ABSENT_SLOT_CODES: readonly (string | undefined)[] = Object.freeze([
  MISSING_CODE,
  NOT_DIRECTORY_CODE,
]);

function reasonOf(thrown: unknown): string {
  return errorCode(thrown) ?? errorMessage(thrown);
}

function failed(message: string, thrown: unknown): ScriptIoError {
  return new ScriptIoError({ message, code: errorCode(thrown) });
}

function attempt<A>(
  call: () => A,
  message: (thrown: unknown) => string,
): SyncResult<A, ScriptIoError> {
  return airlockSync(call, (thrown) => failed(message(thrown), thrown));
}

export function readBytesSync(file: string, label: string): SyncResult<Buffer, ScriptIoError> {
  return attempt(
    () => readFileSync(file),
    (thrown) => `${label} cannot be read: ${reasonOf(thrown)}`,
  );
}

export function readTextSync(file: string, label: string): SyncResult<string, ScriptIoError> {
  return attempt(
    () => readFileSync(file, 'utf8'),
    (thrown) => `${label} cannot be read: ${reasonOf(thrown)}`,
  );
}

export function parseJsonSync(text: string, label: string): SyncResult<unknown, ScriptIoError> {
  return attempt(
    (): unknown => JSON.parse(text),
    () => `${label} is not valid JSON`,
  );
}

export function readJsonFileSync(file: string, label: string): SyncResult<unknown, ScriptIoError> {
  const text = readTextSync(file, label);
  return text.kind === 'ok' ? parseJsonSync(text.value, label) : text;
}

export function realPath(file: string): SyncResult<string, ScriptIoError> {
  return attempt(
    () => realpathSync(file),
    (thrown) => errorMessage(thrown),
  );
}

export async function readBytes(
  file: string,
  label: string,
): Promise<Result<Buffer, ScriptIoError>> {
  return Promise.resolve(readBytesSync(file, label));
}

export async function readText(
  file: string,
  label: string,
): Promise<Result<string, ScriptIoError>> {
  return Promise.resolve(readTextSync(file, label));
}

export async function parseJson(
  text: string,
  label: string,
): Promise<Result<unknown, ScriptIoError>> {
  return Promise.resolve(parseJsonSync(text, label));
}

export async function readJsonFile(
  file: string,
  label: string,
): Promise<Result<unknown, ScriptIoError>> {
  return Promise.resolve(readJsonFileSync(file, label));
}

export function listDirectory(folder: string): SyncResult<readonly string[], ScriptIoError> {
  const listed = attempt(
    () => readdirSync(folder),
    (thrown) => errorMessage(thrown),
  );
  if (listed.kind !== 'failure') return listed;
  if (listed.error.code === MISSING_CODE) return ok([]);
  if (listed.error.code !== NOT_DIRECTORY_CODE) return listed;
  const there = attempt(
    () => existsSync(folder),
    (thrown) => errorMessage(thrown),
  );
  if (there.kind !== 'ok') return there;
  return there.value ? listed : ok([]);
}

export function hasDirectoryEntry(file: string): SyncResult<boolean, ScriptIoError> {
  const looked = attempt(
    () => lstatSync(file),
    (thrown) => errorMessage(thrown),
  );
  if (looked.kind === 'ok') return ok(true);
  if (looked.kind !== 'failure') return looked;
  return ABSENT_SLOT_CODES.includes(looked.error.code) ? ok(false) : looked;
}

export async function runCommand(
  command: string,
  args: readonly string[],
  options: RunCommandOptions,
): Promise<Result<string, ScriptIoError>> {
  return Promise.resolve(
    attempt(
      () =>
        execFileSync(command, [...args], {
          cwd: options.cwd,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'inherit'],
        }),
      (thrown) => errorMessage(thrown),
    ),
  );
}
