import { panic } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';

export function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : panic(new Error(`expected ok, got ${result.kind}`));
}
