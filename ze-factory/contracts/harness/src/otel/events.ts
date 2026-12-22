import type { HarnessID } from '@better-effect/zf-model';

export interface SessionKey {
  readonly harness: HarnessID;
  readonly sessionID: string;
}

export type EventKind =
  | 'prompt'
  | 'model-end'
  | 'model-error'
  | 'first-token'
  | 'tool-start'
  | 'tool-end'
  | 'response'
  | 'other';

export interface SessionEvent {
  readonly key: SessionKey;
  readonly time: number;
  readonly kind: EventKind;
  readonly name: string;
  readonly id: string;
  readonly text: string;
  readonly model: string;
  readonly status: string;
  readonly duration: number;
  readonly firstToken: number;
  readonly tokensIn: number;
  readonly tokensCacheWrite?: number | undefined;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly requests?: number | undefined;
  readonly cost: number;
}

export interface UsageEvent {
  readonly harness: HarnessID;
  readonly sessionID: string;
  readonly time: number;
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensCacheWrite?: number | undefined;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly requests?: number | undefined;
  readonly cost: number;
}
