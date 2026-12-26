import type { Answer, HarnessID, JobName } from '@better-effect/zf-model';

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
  readonly leftOut?: readonly string[];
  readonly only?: ReadonlySet<string>;
  readonly resumed?: boolean;
  readonly listSlots?: boolean;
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
  | {
      readonly start: 'needs-person' | 'not-started';
      readonly why: string;
      readonly screen?: string;
      readonly exited?: true;
    };
export interface EndInput {
  readonly slot: string;
  readonly transcript?: string | undefined;
  readonly next:
    | { readonly harness: HarnessID; readonly model: string; readonly vendor: string }
    | undefined;
  readonly deadline: number | undefined;
  readonly coreId: string | undefined;
}
export type EndOutcome = 'skipped' | 'ended' | 'needs-person' | 'deferred';
