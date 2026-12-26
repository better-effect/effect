import { NamedError } from '@better-effect/core';
import type { Issue } from '@better-effect/schema';

export class ConfigError extends NamedError('ConfigError')<{
  readonly issues: readonly Issue[];
  readonly cause?: unknown;
  readonly message?: string;
}> {}
