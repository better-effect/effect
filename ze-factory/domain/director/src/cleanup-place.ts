import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError, StateError } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import type { CleanupMemory, CleanupReport } from './worktree-cleanup.ts';

export interface CleanupPlace {
  readonly cursor: string | undefined;
  readonly rest?: readonly string[] | undefined;
}
export interface PlacePorts {
  readonly log: Log;
  readonly read: () => Op<string | undefined, StateError>;
  readonly write: (text: string) => Op<void, StateError>;
}
type CleanupStep = (input: {
  readonly now: number;
  readonly limit: number;
}) => Op<CleanupReport, StateError | GitError>;

export const placeText: (place: CleanupPlace) => string = notImplemented;
export const parsePlace: (text: string) => CleanupPlace | undefined = notImplemented;
export const keepingPlace: (
  ports: PlacePorts,
  memory: CleanupMemory,
  step: CleanupStep,
) => CleanupStep = notImplemented;
