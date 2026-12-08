import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { LintParityError } from '../errors.ts';

export interface DirectoryEntry {
  readonly name: string;
  readonly isDirectory: boolean;
}

export interface ExecOutput {
  readonly stdout: string;
  readonly stderr: string;
}

export const readTextFile: (file: string) => Promise<Result<string, LintParityError>> =
  notImplemented;

export const writeTextFile: (file: string, text: string) => Promise<Result<void, LintParityError>> =
  notImplemented;

export const makeDirectory: (dir: string) => Promise<Result<void, LintParityError>> =
  notImplemented;

export const copyDirectory: (from: string, to: string) => Promise<Result<void, LintParityError>> =
  notImplemented;

export const listEntries: (
  dir: string,
) => Promise<Result<readonly DirectoryEntry[], LintParityError>> = notImplemented;

export const realPath: (file: string) => Promise<Result<string, LintParityError>> = notImplemented;

export const resolveModule: (
  fromFile: string,
  specifier: string,
) => Promise<Result<string, LintParityError>> = notImplemented;

export const parseJson: (text: string, label: string) => Promise<Result<unknown, LintParityError>> =
  notImplemented;

export const execHost: (
  bin: string,
  args: readonly string[],
  cwd: string,
) => Promise<Result<ExecOutput, LintParityError>> = notImplemented;
