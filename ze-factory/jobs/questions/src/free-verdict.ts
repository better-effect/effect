import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
import type { LabelTimes } from '@better-effect/zf-ports';
import type { ReplyFacts } from '@better-effect/zf-process-rules';
export const OWNER_LABEL = 'wait:owner';
export const REST_MS = 7_200_000;
export type StayReason =
  | 'kind'
  | 'person-text'
  | 'label-unread'
  | 'no-question'
  | 'never'
  | 'person-act'
  | 'no-number'
  | 'open'
  | 'label-newer'
  | 'label-unexplained'
  | 'reply-keeps-label'
  | 'reply-not-final'
  | 'later-word'
  | 'rest'
  | 'settled-only';
export type FreeVerdict =
  | {
      readonly kind: 'free';
      readonly replies: readonly ReplyFacts[];
      readonly ids: readonly string[];
    }
  | { readonly kind: 'stays'; readonly why: StayReason };
export interface FreeInput {
  readonly labels: readonly string[];
  readonly body: string;
  readonly times: LabelTimes;
  readonly comments: readonly TrackerComment[];
  readonly now: number;
  readonly settledFrees: boolean;
}
export const freeVerdictOf: (input: FreeInput) => FreeVerdict = () => notImplemented();
