import { lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import type { SyncResult } from '@better-effect/kernel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { attempt } from './setup-system.ts';

type Answer<A> = SyncResult<A, SetupError>;
export type FolderState = 'missing' | 'ready' | 'link' | 'no-folder' | 'other-owner' | 'open-mode';
export type LinkState = 'linked' | 'own-login' | 'no-login';

const PRIVATE_FOLDER = 0o700;
const MODE_BITS = 0o777;
const NO_THROW = Object.freeze({ throwIfNoEntry: false });

export function folderState(folder: string): Answer<FolderState> {
  return attempt(() => {
    const found = lstatSync(folder, NO_THROW);
    if (found === undefined) return 'missing';
    if (found.isSymbolicLink()) return 'link';
    if (!found.isDirectory()) return 'no-folder';
    if (process.getuid !== undefined && found.uid !== process.getuid()) return 'other-owner';
    return (found.mode & MODE_BITS) === PRIVATE_FOLDER ? 'ready' : 'open-mode';
  });
}

export function makePrivateFolder(folder: string): Answer<void> {
  return attempt(() => {
    mkdirSync(folder, { recursive: true, mode: PRIVATE_FOLDER });
  });
}

export function pointLink(link: string, target: string): Answer<LinkState> {
  return attempt(() => {
    const found = lstatSync(link, NO_THROW);
    if (found !== undefined && !found.isSymbolicLink()) return 'own-login';
    if (found !== undefined && path.resolve(path.dirname(link), readlinkSync(link)) === target) {
      return 'linked';
    }
    if (found !== undefined) unlinkSync(link);
    if (lstatSync(target, NO_THROW) === undefined) return 'no-login';
    symlinkSync(target, link);
    return 'linked';
  });
}
