import { notImplemented } from '@better-effect/kernel';
import type { ClassifyOptions, DatabaseFailure } from './failures.ts';

/** The failure for what a Postgres, MySQL or SQLite driver threw; it never throws itself. @see https://better-effect.dev/api/sql-pg/toDatabaseFailure */
export const toDatabaseFailure: (thrown: unknown, options?: ClassifyOptions) => DatabaseFailure =
  notImplemented;
