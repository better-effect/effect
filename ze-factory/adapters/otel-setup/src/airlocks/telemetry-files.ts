import { lstatSync, readdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import type { SyncResult } from '@better-effect/kernel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { attempt } from './setup-system.ts';

export interface FoundFile {
  readonly name: string;
  readonly bytes: number;
  readonly changedAt: number;
}
export interface FolderSystem {
  readonly names: (folder: string) => SyncResult<readonly string[] | undefined, SetupError>;
  readonly look: (folder: string, name: string) => SyncResult<FoundFile | undefined, SetupError>;
  readonly remove: (folder: string, name: string) => SyncResult<void, SetupError>;
}

const NO_THROW = Object.freeze({ throwIfNoEntry: false });

export const FOLDER_SYSTEM: FolderSystem = Object.freeze({
  names: (folder: string) =>
    attempt(() =>
      lstatSync(folder, NO_THROW)?.isDirectory() === true ? readdirSync(folder) : undefined,
    ),
  look: (folder: string, name: string) =>
    attempt(() => {
      const found = lstatSync(path.join(folder, name), NO_THROW);
      return found?.isFile() === true
        ? { name, bytes: found.size, changedAt: found.mtimeMs }
        : undefined;
    }),
  remove: (folder: string, name: string) =>
    attempt(() => {
      unlinkSync(path.join(folder, name));
    }),
});
