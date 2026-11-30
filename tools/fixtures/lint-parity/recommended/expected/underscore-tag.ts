import type { TaggedError } from '@better-effect/core';

type Failure = TaggedError<'NotFound'> | TaggedError<'Gone'>;

export function label(e: Failure): string {
  if (e._tag === 'NotFound') {
    return 'missing';
  }
  return 'gone';
}
