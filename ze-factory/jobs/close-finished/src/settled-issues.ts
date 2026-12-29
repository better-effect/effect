import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';

export interface SettledItem {
  readonly number: number;
  readonly body: string;
  readonly labels: readonly string[];
  readonly comments: readonly TrackerComment[];
  readonly now: number;
}

export interface SettledClose {
  readonly word: 'Verified' | 'Not needed';
  readonly reason: 'completed' | 'not planned';
  readonly url: string;
}

export type Settled = SettledClose | 'young' | undefined;

export const settledCloseOf: (item: SettledItem) => Settled = () => notImplemented();
