import type { Op } from '@better-effect/kernel';
import type { OwnerProof, OwnerStanding } from '@better-effect/zf-ports';
import type { RUNNER_FAULT_CLASS } from '@better-effect/zf-model';
import type {
  Continuation,
  ItemSnapshot,
  FailureClass,
  Independence,
  Outcome,
  WorkState,
} from '@better-effect/zf-model';

export interface Claimed {
  readonly slot: string;
  readonly runId: string;
  readonly runDir: string;
  readonly issue: number;
  readonly state: WorkState;
  readonly pull: number | undefined;
  readonly claimRef: string;
  readonly claimCommentId: number;
  readonly snapshot: ItemSnapshot;
  readonly independence: Independence | null;
  readonly continues: Continuation | undefined;
}
export interface ClaimTick {
  readonly claimed: readonly Claimed[];
  readonly idle: readonly string[];
  readonly resumed: readonly string[];
  readonly boardFailure: FailureClass | 'pick' | undefined;
  readonly fatal: 'credentials-lost' | 'permission-denied' | typeof RUNNER_FAULT_CLASS | undefined;
}
export type BeatResult =
  | { readonly kind: 'beaten'; readonly leaseUntil: string }
  | { readonly kind: 'unknown'; readonly failures: number }
  | { readonly kind: 'lost'; readonly why: string }
  | { readonly kind: 'stopped' };
export interface BeatEnd {
  readonly kind: 'ownership-lost' | 'ownership-unknown';
  readonly why: string;
}
export interface BeatHandle {
  readonly beatNow: () => Op<BeatResult>;
  readonly hold: <A, E>(work: Op<A, E>) => Op<A, E>;
  readonly ownership: () => 'verified' | 'unknown' | 'lost';
  readonly proof?: () => OwnerProof | undefined;
  readonly standing?: () => OwnerStanding;
  readonly stop: () => void;
}
export type RecoverAction =
  | {
      readonly kind: 'continue';
      readonly slot: string;
      readonly phase: 'claimed' | 'ordered' | 'launched' | 'running';
    }
  | {
      readonly kind: 'finish';
      readonly slot: string;
      readonly outcome: Outcome | undefined;
      readonly cause: string;
    }
  | { readonly kind: 'drop' | 'wait'; readonly slot: string; readonly why: string }
  | { readonly kind: 'clear'; readonly slot: string };

export interface MainHeadMemory {
  at: number;
  read: Promise<string | undefined> | undefined;
}
