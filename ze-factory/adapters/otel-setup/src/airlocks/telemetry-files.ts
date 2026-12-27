import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { notImplemented } from '@better-effect/kernel';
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

export const FOLDER_SYSTEM: FolderSystem = Object.freeze({
  names: notImplemented,
  look: notImplemented,
  remove: (folder: string, name: string) =>
    attempt(() => {
      unlinkSync(path.join(folder, name));
    }),
});
