import { notImplemented } from '@better-effect/kernel';
import type { AirlockClash } from './report-model.ts';

export interface AirlockPlacement {
  readonly written: readonly string[];
  readonly clashes: readonly AirlockClash[];
  readonly notes: readonly string[];
}

export type Snapshot<Value> =
  | { readonly kind: 'read'; readonly value: Value }
  | { readonly kind: 'unreadable'; readonly message: string };

export const snapshotClashes: (value: unknown) => Snapshot<readonly AirlockClash[]> =
  notImplemented;

export const snapshotPlacement: (value: unknown) => Snapshot<AirlockPlacement> = notImplemented;
