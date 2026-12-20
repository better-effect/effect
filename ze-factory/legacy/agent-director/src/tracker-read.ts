import { map, recover } from '@better-effect/core';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from './errors.ts';

export type Read<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: TrackerError };

export function readOf<A>(source: Op<A, TrackerError>): Op<Read<A>> {
  return recover(
    map(source, (value): Read<A> => ({ ok: true, value })),
    { TrackerError: (error: TrackerError): Read<A> => ({ ok: false, error }) },
  );
}

export function errorText(error: TrackerError): string {
  return `${error.class}: ${error.message}`;
}
