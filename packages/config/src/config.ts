import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import type { InferOutput, StandardSchema } from '@better-effect/schema';
import type { ConfigError } from './config-error.ts';
import type { ConfigSource } from './types.ts';

export const config: <S extends StandardSchema>(
  schema: S,
  source: ConfigSource,
) => Op<InferOutput<S>, ConfigError> = notImplemented;
