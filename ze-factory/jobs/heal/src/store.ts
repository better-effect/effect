import { notImplemented } from '@better-effect/kernel';

export interface HealStore {
  readonly version: 1;
}

export const storeOf: (value: unknown) => HealStore = notImplemented;
