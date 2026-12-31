import { NamedError } from '@better-effect/kit/core';

export class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}

export const isMissing = (e: NotFound): boolean => e.name === 'NotFound';
