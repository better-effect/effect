import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { BoardIssue, StateError } from '@better-effect/zf-model';
import type { Log, RunFolderPort } from '@better-effect/zf-ports';

export const JOB_MEMORY_FOLDER = 'job-memory';
export const TRIAGE_MEMORY_FILE = 'triage.json';

export type Digests = Readonly<Record<string, string>>;
export interface TriageMemory {
  readonly version: 1;
  readonly read: Digests;
  readonly sent: { readonly runId: string; readonly items: Digests } | null;
}
export interface MemoryPorts {
  readonly runs: Pick<RunFolderPort, 'read' | 'write'>;
  readonly log: Log;
}

export const digestOf: (issue: Pick<BoardIssue, 'title' | 'body' | 'labels'>) => string =
  notImplemented;

export const readMemory: (ports: MemoryPorts, dir: string) => Op<TriageMemory, StateError> =
  notImplemented;

export const settledReads: (
  memory: TriageMemory,
  input: { readonly pool: readonly BoardIssue[]; readonly completed: boolean },
) => Digests = notImplemented;

export const writeMemory: (
  ports: MemoryPorts,
  dir: string,
  memory: TriageMemory,
) => Op<void, StateError> = notImplemented;
