import { map, mapError, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { decode } from '@better-effect/schema';
import type { InferOutput, ParseError, StandardSchema } from '@better-effect/schema';
import { readSource } from './airlocks/read-source.ts';
import { ConfigError } from './config-error.ts';
import { snapshotOf } from './snapshot.ts';
import type { ConfigSource } from './types.ts';

function toConfigError(error: ParseError): ConfigError {
  return new ConfigError({ issues: error.issues });
}

/**
 * Makes an op that reads a source once for each run, checks a copy of it with a schema and gives the output of the validator, or one `ConfigError` with every problem.
 * @see https://better-effect.dev/api/config/config
 */
export function config<S extends StandardSchema>(
  schema: S,
  source: ConfigSource,
): Op<InferOutput<S>, ConfigError> {
  const decoder = decode(schema);
  const loaded = op<{ errors: ConfigError }>('config')(async (ctx) => {
    const given = await ctx.use(readSource(source));
    const snapshot = snapshotOf(given.value);
    if (snapshot.kind !== 'ok') return ctx.fail(snapshot.error);
    const checked = map(decoder(snapshot.value), (value) => ({ value }));
    return await ctx.use(mapError(checked, toConfigError));
  });
  return Object.defineProperty(
    map(loaded, ({ value }) => value),
    'name',
    { value: 'config' },
  );
}
