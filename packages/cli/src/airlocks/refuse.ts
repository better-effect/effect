import { err, unwrap } from '@better-effect/core';

export function refuse(failure: Error): never {
  return unwrap<never, Error>(err(failure));
}
