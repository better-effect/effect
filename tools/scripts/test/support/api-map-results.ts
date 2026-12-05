import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { ApiMapError } from '../../api-map-error.ts';

export const NO_FAILURE_TEXT = 'no failure';

export function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

export function messageOf<A>(result: Result<A, ApiMapError>): string {
  return result.kind === 'failure' ? result.error.message : NO_FAILURE_TEXT;
}
