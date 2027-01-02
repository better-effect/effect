import type { StandardResult, StandardSchema } from '@better-effect/schema';
import { number, object, optional, picklist, string } from 'valibot';
import type { ConfigRecord } from '../../src/index.ts';

export const SOURCE_FAILED = 'the config source failed';

type Validate<Out> = (value: unknown) => StandardResult<Out> | Promise<StandardResult<Out>>;

export function validator<Out>(validate: Validate<Out>): StandardSchema<unknown, Out> {
  return { '~standard': { version: 1, vendor: 'fixture', validate } };
}

interface Recorder {
  readonly schema: StandardSchema;
  readonly seen: unknown[];
}

export function recorder(): Recorder {
  const seen: unknown[] = [];
  const schema = validator<unknown>((value) => {
    seen.push(value);
    return { value };
  });
  return { schema, seen };
}

export function withoutPrototype(fields: ConfigRecord): object {
  const target = { ...fields };
  Reflect.setPrototypeOf(target, null);
  return target;
}

export const Host = object({ HOST: string('HOST must be text') });

export const WithDefaults = object({
  PORT: optional(number('PORT must be a number'), 3000),
  MODE: optional(picklist(['dev', 'prod'], 'MODE is not known'), 'dev'),
});
