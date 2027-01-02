import { scope } from '../../../kernel/src/scope.ts';
import type { Op } from '../../../kernel/src/types.ts';
import { throwNow } from '../../../kernel/test/support/ops.ts';

export const EXTERNAL = 'external';

export function spawnAll<A, E>(children: readonly Op<A, E>[]): Op<string, E> {
  return scope<string, E>(
    async (group) => {
      for (const child of children) {
        group.spawn(child);
      }
      return Promise.resolve('body');
    },
    { onExit: 'join' },
  );
}

export function trappedProxy(): object {
  return new Proxy({}, { getPrototypeOf: () => throwNow(new Error('trap')) });
}

export function isStopReason(reason: unknown, value: unknown): boolean {
  return value === undefined
    ? reason instanceof DOMException && reason.name === 'AbortError'
    : Object.is(reason, value);
}
