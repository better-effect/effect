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
