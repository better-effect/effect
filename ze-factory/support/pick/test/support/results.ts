import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}
