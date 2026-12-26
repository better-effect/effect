import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { MeasureError } from '../size-check-error.ts';

export interface BundleSettings {
  readonly external: readonly string[];
  readonly target: string;
}

export interface Bundled {
  readonly code: string | undefined;
  readonly raw: number;
}

export const bundleSize: (
  entryPath: string,
  settings: BundleSettings,
) => Promise<Result<Bundled, MeasureError>> = notImplemented;
