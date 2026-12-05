import type { StandardResult, StandardSchema } from '../../src/index.ts';
import type { StandardJSONSchema } from '../../src/types.ts';

type Validate<Out> = (value: unknown) => StandardResult<Out> | Promise<StandardResult<Out>>;

export function validator<In, Out = In>(validate: Validate<Out>): StandardSchema<In, Out> {
  return { '~standard': { version: 1, vendor: 'fixture', validate } };
}

export function countingValidator<Out>(answer: (value: unknown) => StandardResult<Out>): {
  readonly schema: StandardSchema<unknown, Out>;
  readonly seen: unknown[];
} {
  const seen: unknown[] = [];
  const schema = validator<unknown, Out>((value) => {
    seen.push(value);
    return answer(value);
  });
  return { schema, seen };
}

export interface Converter {
  readonly calls: Record<string, unknown>[];
}

export function withConverter(
  make: (options: Record<string, unknown>) => Record<string, unknown>,
): StandardSchema<unknown, unknown> & StandardJSONSchema<unknown, unknown> & Converter {
  const calls: Record<string, unknown>[] = [];
  const convert = (options: { readonly target: string }): Record<string, unknown> => {
    calls.push({ ...options });
    return make({ ...options });
  };
  return {
    calls,
    '~standard': {
      version: 1,
      vendor: 'fixture',
      validate: (value) => ({ value }),
      jsonSchema: { input: convert, output: convert },
    },
  };
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export async function flushAll(times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise<void>((resolve) => {
      // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario yields to the event loop on purpose
      setImmediate(resolve);
    });
  }
}

/* rslint-disable @typescript-eslint/prefer-promise-reject-errors -- the reason is arbitrary on purpose */
export function rejectWith(reason: unknown): Promise<never> {
  return Promise.reject(reason);
}
