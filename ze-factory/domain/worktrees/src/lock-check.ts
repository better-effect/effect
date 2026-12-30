import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';

export type LockRead =
  | { readonly kind: 'read'; readonly documents: readonly (readonly string[])[] }
  | { readonly kind: 'unfit'; readonly line: number };

export interface LockPlace {
  readonly git: Pick<GitPort, 'showFile'>;
  readonly files: Pick<RunFiles, 'readText'>;
  readonly worktree: string;
  readonly head: string;
}

export type LockCheck =
  | { readonly kind: 'listed' }
  | { readonly kind: 'unlisted' | 'unfit'; readonly text: string }
  | { readonly kind: 'unread' };

export const lockedPackages: (lock: string) => LockRead = notImplemented;
export const comparedLock: (lock: string, known: Readonly<Record<string, string>>) => LockCheck =
  notImplemented;
export const checkLock: (place: LockPlace) => Op<LockCheck> = notImplemented;
