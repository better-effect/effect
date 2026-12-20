import type { Answer, HarnessID, JobName } from '@better-effect/zf-model/internal/model.ts';

export interface SlotReport {
  readonly slot: string;
  readonly harness: HarnessID;
  readonly model: string;
  readonly start: 'ready' | 'reused' | 'needs-person' | 'not-started';
  readonly why: string | undefined;
}
export interface EnsureInput {
  readonly answer: Answer;
  readonly coreId: string | undefined;
  readonly jobs?: readonly JobName[];
}
export interface EnsureReport {
  readonly reports: readonly SlotReport[];
  readonly warnings: readonly string[];
  readonly pendingChange: ReadonlyMap<
    string,
    { readonly harness: HarnessID; readonly model: string; readonly vendor: string }
  >;
  readonly retiring: readonly string[];
}
export type StartResult =
  | { readonly start: 'ready' }
  | { readonly start: 'needs-person' | 'not-started'; readonly why: string };
export interface ClearInput {
  readonly slot: string;
  readonly proofText: string | undefined;
  readonly transcript?: string | undefined;
  readonly next:
    | { readonly harness: HarnessID; readonly model: string; readonly vendor: string }
    | undefined;
  readonly deadline: number | undefined;
  readonly coreId: string | undefined;
}
export type ClearOutcome =
  | 'skipped'
  | 'cleared'
  | 'restarted'
  | 'waiting'
  | 'needs-person'
  | 'deferred';
