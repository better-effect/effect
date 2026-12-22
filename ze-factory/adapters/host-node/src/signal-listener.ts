import process from 'node:process';
import type { SignalPort, Signals } from '@better-effect/zf-ports';

export type SignalName = 'SIGINT' | 'SIGTERM' | 'SIGHUP';

export interface SignalTarget {
  readonly on: (name: SignalName, handler: () => void) => unknown;
  readonly off: (name: SignalName, handler: () => void) => unknown;
}

export interface SignalHooks {
  readonly onQuiet?: (name: 'SIGHUP' | 'SIGTERM') => void;
  readonly force?: { readonly after: number; readonly run: () => void };
}

export const FORCE_AFTER = 4;

export interface SignalListener extends SignalPort {
  readonly close: () => void;
}

export const WATCHED_SIGNALS: readonly SignalName[] = Object.freeze([
  'SIGINT',
  'SIGTERM',
  'SIGHUP',
]);

export function listenSignals(
  target: SignalTarget = process,
  hooks: SignalHooks = {},
): SignalListener {
  const seen = { sigint: 0, sigterm: 0 };
  let waiting: (() => void)[] = [];
  const handlers = new Map<SignalName, () => void>();
  const handlerOf =
    (name: SignalName): (() => void) =>
    () => {
      if (name === 'SIGINT') {
        seen.sigint += 1;
      } else {
        seen.sigterm += 1;
        hooks.onQuiet?.(name);
      }
      const wake = waiting;
      waiting = [];
      for (const resolve of wake) resolve();
      if (hooks.force !== undefined && seen.sigint + seen.sigterm === hooks.force.after) {
        hooks.force.run();
      }
    };
  for (const name of WATCHED_SIGNALS) {
    const handler = handlerOf(name);
    handlers.set(name, handler);
    target.on(name, handler);
  }
  return {
    counts: (): Signals => ({ sigint: seen.sigint, sigterm: seen.sigterm }),
    arrival: async () =>
      new Promise<void>((resolve) => {
        waiting.push(resolve);
      }),
    close: () => {
      for (const [name, handler] of handlers) target.off(name, handler);
      handlers.clear();
    },
  };
}
