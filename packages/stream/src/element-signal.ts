import { run, scope, unreachable } from '@better-effect/kernel';
import type { Scope } from '@better-effect/kernel';

export interface ElementSignal {
  readonly signal: AbortSignal;
  readonly abort: () => Promise<void>;
  readonly release: () => Promise<void>;
}

export function openElementSignal(): ElementSignal {
  const held = Promise.withResolvers<undefined>();
  const handle: { scope?: Scope<never, object> } = {};
  const body = async (opened: Scope<never, object>): Promise<undefined> => {
    handle.scope = opened;
    return held.promise;
  };
  const ended = run(scope(body, { onExit: 'join' }));
  const opened = handle.scope;
  if (opened === undefined) return unreachable('stream: the element scope did not start at once');
  return {
    signal: opened.signal,
    abort: async () => opened.abort(new DOMException('the iteration has stopped', 'AbortError')),
    release: async () => {
      held.resolve(undefined);
      await ended;
    },
  };
}
