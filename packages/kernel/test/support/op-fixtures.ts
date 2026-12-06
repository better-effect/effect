import { NamedError } from '../../src/named-error.ts';

export class NotFound extends NamedError('NotFound')<{ id: string }> {}

export const NONE = {};
