import { err, unreachable, unwrap } from '@better-effect/core';

export function refuse(failure: Error): never {
  return unwrap<never, Error>(err(failure));
}

export function rethrow(thrown: unknown): never {
  return unreachable(`not implemented: ${String(thrown)}`);
}
