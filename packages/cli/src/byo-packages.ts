import { notImplemented } from '@better-effect/kernel';

export interface ByoRow {
  readonly area: string;
  readonly packages: readonly string[];
}

export const BYO_PACKAGES: readonly ByoRow[] = Object.freeze([]);

export const byoAreaOf: (name: string) => string | undefined = notImplemented;
