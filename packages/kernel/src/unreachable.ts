import { NamedError } from './named-error.ts';
import type { NamedErrorConstructor } from './named-error.ts';
import { panic } from './panic.ts';

const UnreachableError: NamedErrorConstructor<'UnreachableError'> = Object.freeze(
  NamedError('UnreachableError'),
);

export function unreachable(message?: string): never {
  const text = message === undefined ? 'unreachable' : `unreachable: ${message}`;
  return panic(new UnreachableError({ message: text }));
}
