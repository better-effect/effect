import type { Independence } from '@better-effect/zf-model';

export type Eligibility =
  | { readonly kind: 'yes'; readonly independence: Independence | null }
  | { readonly kind: 'no'; readonly why: string }
  | { readonly kind: 'unknown'; readonly why: string };
export interface SlotWorker {
  readonly agentId: string;
  readonly model: string;
  readonly vendor: string;
}
export interface EligibilityComment {
  readonly id: number;
  readonly createdAt: string;
  readonly body: string;
}
export interface EligibilitySnapshot {
  readonly labels: readonly string[];
  readonly body: string;
  readonly headSha: string | undefined;
  readonly issueComments: readonly EligibilityComment[];
  readonly pullComments: readonly EligibilityComment[];
  readonly reviews: readonly EligibilityComment[];
  readonly workModel?: string;
}
export type ReviewStage = 'plan-review' | 'red-review' | 'code-review';
export type Artifact = 'plan' | 'tests' | 'code';
export type MarkerWord =
  | 'PLAN READY'
  | 'VERIFIED'
  | 'RED READY'
  | 'GREEN READY'
  | 'DISPUTE ACCEPTED'
  | 'REVIEW GRANT'
  | 'CLAIM'
  | 'VERDICT';
export interface ItemMarker {
  readonly id: number;
  readonly createdAt: string;
  readonly word: MarkerWord;
  readonly fields: ReadonlyMap<string, string>;
  readonly lines: readonly string[];
}
export interface Verdict {
  readonly id: number;
  readonly createdAt: string;
  readonly approved: boolean;
  readonly stage: ReviewStage | undefined;
  readonly reviewer: string | undefined;
  readonly independence: Independence | undefined;
  readonly sha: string | undefined;
}
export type Contributors =
  | { readonly kind: 'ok'; readonly ids: ReadonlySet<string> }
  | {
      readonly kind: 'unknown';
      readonly why: string;
      readonly ids: ReadonlySet<string>;
    };
