import { NamedError } from '@better-effect/core';

export class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}

export const isMissing = (e: NotFound): boolean => e.name === 'NotFound';
