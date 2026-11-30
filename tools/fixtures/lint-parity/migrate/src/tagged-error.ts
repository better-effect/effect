import { Data } from 'effect';

export class NotFound extends Data.TaggedError('NotFound')<{ readonly id: string }> {}

export const isMissing = (e: NotFound): boolean => e._tag === 'NotFound';
