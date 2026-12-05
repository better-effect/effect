import { NamedError, err, unwrap } from '@better-effect/kernel';

class AssertionError extends NamedError('AssertionError') {}

export function failAssertion(message: string, cause: unknown): never {
  return unwrap<never, AssertionError>(err(new AssertionError({ message, cause })));
}
