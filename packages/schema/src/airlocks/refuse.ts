import { err, unwrap } from '@better-effect/core';

export const NO_ENCODE_MESSAGE =
  'encode needs a validator that can run backwards: wrap the schema in codec(schema, encodeFn)';
export const NOT_ZOD_MESSAGE = 'encode: a schema with vendor zod must be a zod/mini or zod schema';

function refuse(message: string): never {
  return unwrap<never, TypeError>(err(new TypeError(message)));
}

export function refuseNotStandard(caller: string): never {
  return refuse(`${caller} needs a Standard Schema validator (a '~standard.validate' function)`);
}

export function refuseNoEncode(): never {
  return refuse(NO_ENCODE_MESSAGE);
}

export function refuseNotZod(): never {
  return refuse(NOT_ZOD_MESSAGE);
}
