import { Tagged } from '@better-effect/core';

export class NotFound extends Tagged('NotFound')<{ readonly id: string }> {}

export const isMissing = (e: NotFound): boolean => e.name === 'NotFound';
