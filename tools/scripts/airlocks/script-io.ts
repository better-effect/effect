import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ScriptIoError } from '../script-io-error.ts';

export interface RunCommandOptions {
  readonly cwd?: string;
}

function reasonOf(thrown: unknown): string {
  if (!(thrown instanceof Error)) return String(thrown);
  return 'code' in thrown && typeof thrown.code === 'string' ? thrown.code : thrown.message;
}

const failing = (message: (thrown: unknown) => string): Airlock<ScriptIoError> =>
  airlock({
    classify: (thrown) => new ScriptIoError({ message: message(thrown) }),
    retryOnError: false,
  });

export async function readBytes(
  file: string,
  label: string,
): Promise<Result<Buffer, ScriptIoError>> {
  const read = failing((thrown) => `${label} cannot be read: ${reasonOf(thrown)}`);
  return run(read(() => readFileSync(file)));
}

export async function readText(
  file: string,
  label: string,
): Promise<Result<string, ScriptIoError>> {
  const read = failing((thrown) => `${label} cannot be read: ${reasonOf(thrown)}`);
  return run(read(() => readFileSync(file, 'utf8')));
}

export async function parseJson(
  text: string,
  label: string,
): Promise<Result<unknown, ScriptIoError>> {
  const parse = failing(() => `${label} is not valid JSON`);
  return run(parse((): unknown => JSON.parse(text)));
}

export async function runCommand(
  command: string,
  args: readonly string[],
  options: RunCommandOptions,
): Promise<Result<string, ScriptIoError>> {
  const execute = failing((thrown) => (thrown instanceof Error ? thrown.message : String(thrown)));
  return run(
    execute(() =>
      execFileSync(command, [...args], {
        cwd: options.cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
      }),
    ),
  );
}
