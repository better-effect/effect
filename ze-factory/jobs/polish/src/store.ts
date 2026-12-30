import { notImplemented } from '@better-effect/kernel';
import type { ReadPage } from './pages.ts';

export interface SentPass {
  readonly runId: string;
  readonly at: string;
  readonly pages: readonly string[];
}

export interface PolishStore {
  readonly version: 1;
  readonly sent: SentPass | undefined;
  readonly read: readonly ReadPage[];
}

export const storeOf: (value: unknown) => PolishStore = () => {
  return notImplemented();
};
