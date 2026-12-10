import { NamedError } from './named-error.ts';
import { panic } from './panic.ts';

const NotImplemented = NamedError('NotImplemented');

export function notImplemented(): never {
  return panic(new NotImplemented({ message: 'not implemented (RED placeholder)' }));
}
