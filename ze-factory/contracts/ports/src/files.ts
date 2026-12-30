import type { Op } from '@better-effect/kernel';
import type { StateError, Answer, DirectorState } from '@better-effect/zf-model';

export interface StateStore {
  read: () => Op<DirectorState | undefined, StateError>;
  write: (state: DirectorState) => Op<void, StateError>;
  lock: () => Op<'locked' | { readonly pid: number }, StateError>;
  holder: () => Op<number | undefined, StateError>;
  unlock: () => Op<void, StateError>;
}
export interface AnswerFile {
  read: () => Op<string | undefined, StateError>;
  write: (answer: Answer) => Op<void, StateError>;
}
export interface StopFilePort {
  read: () => Op<string | undefined, StateError>;
  write: (text: string) => Op<void, StateError>;
  remove: () => Op<void, StateError>;
}
export type SafeRefusal = 'link' | 'not-regular' | 'too-large' | 'outside';
export type SafeRead =
  | { readonly kind: 'text'; readonly text: string; readonly size: number }
  | { readonly kind: 'missing' }
  | { readonly kind: 'refused'; readonly why: SafeRefusal };
export interface RunFolderInfo {
  readonly dir: string;
  readonly changedAt: number;
  readonly failed: boolean;
}
export interface RunFolderPort {
  make: (runId: string) => Op<string, StateError>;
  write: (dir: string, name: string, text: string) => Op<void, StateError>;
  exists: (dir: string, name: string) => Op<boolean, StateError>;
  read: (dir: string, name: string) => Op<string | undefined, StateError>;
  readSafe: (dir: string, name: string, maxBytes: number) => Op<SafeRead, StateError>;
  remove: (dir: string) => Op<void, StateError>;
  append: (dir: string, name: string, text: string) => Op<void, StateError>;
  rename: (dir: string, from: string, to: string) => Op<void, StateError>;
  list: (dir: string) => Op<readonly string[], StateError>;
  newestChange: (dir: string, ignore?: readonly string[]) => Op<number | undefined, StateError>;
  modifiedAt: (dir: string, name: string) => Op<number | undefined, StateError>;
  listRuns: (root: string) => Op<readonly RunFolderInfo[], StateError>;
  runDirs: (root: string) => Op<readonly string[], StateError>;
}
export interface StrayFilesPort {
  copy: (from: string, to: string) => Op<void, StateError>;
  moveCopied: (from: string, copy: string) => Op<void, StateError>;
}
export interface DirectorFiles {
  readText: (path: string) => Op<string | undefined, StateError>;
  exists: (path: string) => Op<boolean>;
  freeBytes: (path: string) => Op<number | undefined>;
  readonly answers: AnswerFile;
  readonly stop: StopFilePort;
  readonly state: StateStore;
  readonly runs: RunFolderPort;
  readonly strays: StrayFilesPort;
  appendEvent: (line: string) => Op<void, StateError>;
}
