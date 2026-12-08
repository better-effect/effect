import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';

export interface CleanRoomFailure extends Error {
  readonly message: string;
}

export interface JscpdRun {
  readonly status: number | null;
  readonly stderr: string;
}

export const readJsonFile: (file: string) => Promise<Result<unknown, CleanRoomFailure>> =
  notImplemented;

export const pathExists: (target: string) => Promise<boolean> = notImplemented;

export const resolveRealPath: (target: string) => Promise<Result<string, CleanRoomFailure>> =
  notImplemented;

export const writeTextFile: (
  file: string,
  text: string,
) => Promise<Result<void, CleanRoomFailure>> = notImplemented;

export const removeFile: (file: string) => Promise<Result<void, CleanRoomFailure>> = notImplemented;

export const withTempDirectory: <A>(
  prefix: string,
  use: (directory: string) => Promise<A>,
) => Promise<Result<A, CleanRoomFailure>> = notImplemented;

export const runJscpd: (
  args: readonly string[],
  cwd: string,
) => Promise<Result<JscpdRun, CleanRoomFailure>> = notImplemented;
