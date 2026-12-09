import { airlockSync, settleSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { AllowListError } from '../errors.ts';

export interface DirectoryEntry {
  readonly name: string;
  readonly folder: boolean;
}

export type PathKind = 'missing' | 'file' | 'folder';

function kindOf(target: string): PathKind {
  if (!existsSync(target)) {
    return 'missing';
  }
  return statSync(target).isDirectory() ? 'folder' : 'file';
}

export function pathKind(target: string): SyncResult<PathKind, never> {
  return settleSync(() => kindOf(target));
}

export function listEntries(directory: string): SyncResult<readonly DirectoryEntry[], never> {
  return settleSync(() =>
    readdirSync(directory, { withFileTypes: true }).map((entry) => ({
      name: entry.name,
      folder: entry.isDirectory(),
    })),
  );
}

export function readText(file: string): SyncResult<string, never> {
  return settleSync(() => readFileSync(file, 'utf8'));
}

export function parseJson(text: string, message: string): SyncResult<unknown, AllowListError> {
  return airlockSync(
    (): unknown => JSON.parse(text),
    () => new AllowListError({ message }),
  );
}
