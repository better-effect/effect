import { notImplemented } from '@better-effect/kernel';
import type { Result, SyncResult } from '@better-effect/kernel';
import type { AllowListError } from '../errors.ts';

export interface DirectoryEntry {
  readonly name: string;
  readonly folder: boolean;
}

export type PathKind = 'missing' | 'file' | 'folder';

export const pathKind: (path: string) => SyncResult<PathKind, never> = notImplemented;

export const listEntries: (directory: string) => SyncResult<readonly DirectoryEntry[], never> =
  notImplemented;

export const readText: (file: string) => SyncResult<string, never> = notImplemented;

export const parseJson: (text: string, message: string) => SyncResult<unknown, AllowListError> =
  notImplemented;

export const valueOrThrow: <A, E>(result: Result<A, E>) => A = notImplemented;
