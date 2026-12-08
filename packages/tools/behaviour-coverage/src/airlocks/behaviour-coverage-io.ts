import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { BehaviourCoverageError } from '../errors.ts';

export type EntryKind = 'file' | 'directory' | 'link' | 'missing';

export interface DirectoryEntry {
  readonly name: string;
  readonly kind: EntryKind;
}

type Answer<A> = Promise<Result<A, BehaviourCoverageError>>;

export const readTextFile: (file: string) => Answer<string> = notImplemented;

export const parseJsonText: (text: string) => Answer<unknown> = notImplemented;

export const listEntries: (dir: string) => Answer<readonly DirectoryEntry[]> = notImplemented;

export const kindOf: (target: string) => Answer<EntryKind> = notImplemented;

export const realPathOf: (target: string) => Answer<string> = notImplemented;

export const runGit: (dir: string, args: readonly string[], input?: string) => Answer<Buffer> =
  notImplemented;
