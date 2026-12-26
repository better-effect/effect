import type { ConfigError } from './config-error.ts';

export type ConfigRecord = Readonly<Record<string, unknown>>;

export type SourceFunction = (
  signal: AbortSignal,
) => ConfigRecord | ConfigError | PromiseLike<ConfigRecord | ConfigError>;

export type ConfigSource = ConfigRecord | SourceFunction;
