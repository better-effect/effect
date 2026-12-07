import type { NamedError } from '@better-effect/core';

type Failure = NamedError<'NotFound'> | NamedError<'Gone'>;

export function label(e: Failure): string {
  if (e._tag === 'NotFound') {
    return 'missing';
  }
  return 'gone';
}
