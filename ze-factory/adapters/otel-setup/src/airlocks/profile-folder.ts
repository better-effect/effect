import { lstatSync, mkdirSync, readlinkSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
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
    const goal = path.resolve(target);
    const found = lstatSync(link, NO_THROW);
    if (found !== undefined && !found.isSymbolicLink()) return 'own-login';
    const ours = found !== undefined && readlinkSync(link) === goal;
    if (statSync(goal, NO_THROW) === undefined) {
      if (ours) unlinkSync(link);
      return 'no-login';
    }
    if (ours) return 'linked';
    if (found !== undefined) unlinkSync(link);
    symlinkSync(goal, link);
    return 'linked';
  });
}
