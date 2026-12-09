import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import type { GlobalProbeError } from '../errors.ts';

export const execProbe: <E>(
  file: string,
  args: readonly string[],
  options: ExecFileSyncOptionsWithStringEncoding,
  toFailure: (thrown: unknown) => E | undefined,
) => SyncResult<string, E> = notImplemented;

export const readJsonFile: <E>(
  file: string,
  toFailure: (thrown: unknown) => E | undefined,
) => SyncResult<unknown, E> = notImplemented;

export const parseJsonText: <E>(
  text: string,
  toFailure: (thrown: unknown) => E | undefined,
) => SyncResult<unknown, E> = notImplemented;

export const listPackageDirectories: (
  packagesDir: string,
  groups: readonly string[],
  manifestFile: string,
) => SyncResult<readonly string[], GlobalProbeError> = notImplemented;

export const pathExists: (file: string) => SyncResult<boolean, GlobalProbeError> = notImplemented;
