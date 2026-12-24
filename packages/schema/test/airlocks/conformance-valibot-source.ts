export const VALIBOT_FIXTURE_SOURCE = `import {
  checkAsync,
  exactOptional,
  isoTimestamp,
  minLength,
  number,
  object,
  pipe,
  pipeAsync,
  set,
  string,
  transform,
  unknown,
} from 'valibot';
import { codec } from '../../src/index.ts';
import { throwNow } from '../../../kernel/test/support/ops.ts';
import { PASSWORD_MIN_LENGTH } from '../../test/support/conformance-cases.ts';
import type { FamilySchemas, Refinement } from '../../test/support/conformance-cases.ts';

function user() {
  return object({ name: string(), age: number() });
}

function isoDate() {
  return pipe(
    string(),
    isoTimestamp(),
    transform((text) => new Date(text)),
  );
}

export const schemas: FamilySchemas = {
  jitless: () => false,
  user,
  refinedUser: (check: Refinement) => pipeAsync(user(), checkAsync(() => check())),
  numberFromString: () => pipe(string(), transform(Number)),
  password: () => object({ password: pipe(string(), minLength(PASSWORD_MIN_LENGTH)) }),
  refinedString: (check: Refinement) => pipeAsync(string(), checkAsync(() => check())),
  anything: () => unknown(),
  objectSet: () => set(object({ value: string() })),
  optionalValue: () => object({ value: exactOptional(string()) }),
  isoDate: () => codec(isoDate(), (date) => date.toISOString()),
  datedObject: () => codec(object({ at: isoDate() }), (value) => ({ at: value.at.toISOString() })),
  throwingCodec: (error: Error) => codec(string(), () => throwNow(error)),
};
`;
