import type { ConfigError } from './config-error.ts';

/**
 * A record of configuration values, before the schema checks it.
 * @see https://better-effect.dev/api/config/ConfigRecord
 */
export type ConfigRecord = Readonly<Record<string, unknown>>;

/**
 * A source that `config` calls once for each run, with the signal of the run: it gives a record, a promise of one, or a `ConfigError` that fails the run.
 * @see https://better-effect.dev/api/config/SourceFunction
 */
export type SourceFunction = (
  signal: AbortSignal,
) => ConfigRecord | ConfigError | PromiseLike<ConfigRecord | ConfigError>;

/**
 * What `config` reads: a plain record or a `SourceFunction`.
 * @see https://better-effect.dev/api/config/ConfigSource
 */
export type ConfigSource = ConfigRecord | SourceFunction;
