import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';

export type RemoteUnit =
  | { readonly kind: 'spec'; readonly path: string }
  | { readonly kind: 'target'; readonly project: string; readonly target: string };

export interface RemoteTree {
  readonly ours: string;
  readonly theirs?: string;
  readonly patch?: string;
}

export interface RemoteAsk {
  readonly agentId: string;
  readonly issue: number;
  readonly index: number;
  readonly tree: RemoteTree;
  readonly website: boolean;
  readonly units: readonly RemoteUnit[];
  readonly stopped: () => boolean;
}

export interface RemoteUnitRun {
  readonly code: number | undefined;
  readonly note: string | undefined;
  readonly cwd: string;
  readonly line: string;
  readonly output: string;
}

export type RemoteAnswer =
  | {
      readonly kind: 'ran';
      readonly runId: number;
      readonly ours: string;
      readonly theirs: string | undefined;
      readonly units: readonly RemoteUnitRun[];
    }
  | { readonly kind: 'fallback'; readonly why: string };

export interface RequestExecutor {
  readonly free: () => number;
  readonly run: (ask: RemoteAsk) => Op<RemoteAnswer>;
}

export interface CiTextsPort {
  readonly jobText: (jobId: number) => Op<string, TrackerError>;
}
