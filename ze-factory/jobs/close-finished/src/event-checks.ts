import { notImplemented } from '@better-effect/kernel';
import type { PullCheck } from '@better-effect/zf-model';

export type EventCheck =
  | { readonly kind: 'ci-finished'; readonly pr: number }
  | {
      readonly kind: 'ci-job-passed';
      readonly pr: number;
      readonly head: string;
      readonly job: string;
    }
  | { readonly kind: 'main-holds'; readonly file: string; readonly line: string };

export type EventFacts =
  | { readonly kind: 'pull'; readonly headSha: string; readonly checks: readonly PullCheck[] }
  | { readonly kind: 'main'; readonly commit: string; readonly text: string | undefined };

export interface Happened {
  readonly said: string;
  readonly lines: readonly string[];
}

export const eventCheckOf: (issue: {
  readonly title: string;
  readonly body: string;
}) => EventCheck | 'none' | 'unclear' = () => {
  return notImplemented();
};

export const judgeEvent: (check: EventCheck, facts: EventFacts) => Happened | undefined = () => {
  return notImplemented();
};
