import { notImplemented } from '@better-effect/kernel';
import type { ClassifyOptions, DatabaseFailure } from './failures.ts';

/** Classifies a driver error into the stable database failure vocabulary. */
export function toDatabaseFailure(thrown: unknown, options?: ClassifyOptions): DatabaseFailure {
  return notImplemented();
}
