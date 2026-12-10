import { NamedError } from './named-error.ts';
import type { NamedErrorConstructor } from './named-error.ts';
import { panic } from './panic.ts';

const NotImplemented: NamedErrorConstructor<'NotImplemented'> = Object.freeze(
  NamedError('NotImplemented'),
);

export function notImplemented(): never {
  return panic(new NotImplemented({ message: 'not implemented (RED placeholder)' }));
}
