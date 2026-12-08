import { NamedError } from './named-error.ts';

const NotImplemented = NamedError('NotImplemented');

export function notImplemented(): never {
  throw new NotImplemented({ message: 'not implemented (RED placeholder)' });
}
