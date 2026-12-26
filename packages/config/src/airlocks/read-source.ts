import { airlock, err, ok, op, settleSync } from '@better-effect/core';
import type { Airlock, Op, Result } from '@better-effect/core';
import { ConfigError } from '../config-error.ts';
import type { ConfigSource, SourceFunction } from '../types.ts';

const SOURCE_FAILED = 'the config source failed';

interface Given {
  readonly value: unknown;
}

function recognised(value: unknown): Result<ConfigError, unknown> {
  const isConfigError = (candidate: unknown): candidate is ConfigError =>
    candidate instanceof Error &&
    candidate.name === 'ConfigError' &&
    Array.isArray(Reflect.get(candidate, 'issues'));
  const read = settleSync(() => (isConfigError(value) ? ok(value) : err(value)));
  return read.kind === 'ok' ? read.value : err(value);
}

const sourceCall: Airlock<ConfigError> = Object.freeze(
  airlock<ConfigError>({
    classify: (thrown) => {
      const known = recognised(thrown);
      return known.kind === 'ok'
        ? known.value
        : new ConfigError({ issues: [{ message: SOURCE_FAILED, path: [] }], cause: thrown });
    },
    retryOnError: false,
  }),
);

function called(source: SourceFunction): Op<Given, ConfigError> {
  return sourceCall(async (signal) => {
    const pending = Promise.resolve(source(signal));
    const aborted = Promise.withResolvers<never>();
    const onAbort = (): void => {
      aborted.reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    try {
      return { value: await Promise.race([pending, aborted.promise]) };
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  });
}

export function readSource(source: ConfigSource): Op<Given, ConfigError> {
  return op<{ errors: ConfigError }>('config')(async (ctx) => {
    if (typeof source !== 'function') return { value: source };
    const given = await ctx.use(called(source));
    const failure = recognised(given.value);
    if (failure.kind === 'ok') return ctx.fail(failure.value);
    return given;
  });
}
