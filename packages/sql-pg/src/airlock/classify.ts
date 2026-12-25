import { notImplemented } from '@better-effect/kernel';
import type { ClassifyOptions, DatabaseFailure } from './failures.ts';

/** Classifies a driver error into the stable database failure vocabulary. @see https://better-effect.dev/api/sql-pg/to-database-failure */
export function toDatabaseFailure(_thrown: unknown, _options?: ClassifyOptions): DatabaseFailure {
  return notImplemented();
}
