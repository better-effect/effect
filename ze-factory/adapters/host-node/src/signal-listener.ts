import process from 'node:process';
import type { SignalPort, Signals } from '@better-effect/zf-ports';

export type SignalName = 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGCONT';

export const WAKE_SIGNAL = 'SIGCONT';

export interface SignalTarget {
  readonly on: (name: SignalName, handler: () => void) => unknown;
  readonly off: (name: SignalName, handler: () => void) => unknown;
}

export interface SignalHooks {
  readonly onQuiet?: (name: 'SIGHUP' | 'SIGTERM') => void;
  readonly onIgnored?: (name: 'SIGHUP') => void;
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

interface Watch {
  readonly arrival: () => Promise<void>;
  readonly wake: () => void;
  readonly detach: () => void;
}

function watching(target: SignalTarget, handlerOf: (name: SignalName) => () => void): Watch {
  let waiting: (() => void)[] = [];
  const handlers = new Map<SignalName, () => void>();
  for (const name of WATCHED_SIGNALS) {
    const handler = handlerOf(name);
    handlers.set(name, handler);
    target.on(name, handler);
  }
  return {
    arrival: async () =>
      new Promise<void>((resolve) => {
        waiting.push(resolve);
      }),
    wake: () => {
      const now = waiting;
      waiting = [];
      for (const resolve of now) resolve();
    },
    detach: () => {
      for (const [name, handler] of handlers) target.off(name, handler);
      handlers.clear();
    },
  };
}

function countOf(seen: { sigint: number; sigterm: number }): Signals {
  return { sigint: seen.sigint, sigterm: seen.sigterm };
}

export function listenSignals(
  target: SignalTarget = process,
  hooks: SignalHooks = {},
): SignalListener {
  const seen = { sigint: 0, sigterm: 0 };
  let hangupSaid = false;
  const handlerOf =
    (name: SignalName): (() => void) =>
    () => {
      if (name === 'SIGHUP') {
        hooks.onQuiet?.(name);
        if (!hangupSaid) hooks.onIgnored?.(name);
        hangupSaid = true;
        return;
      }
      if (name === 'SIGINT') {
        seen.sigint += 1;
      } else {
        seen.sigterm += 1;
        hooks.onQuiet?.('SIGTERM');
      }
      watch.wake();
      if (hooks.force?.after === seen.sigint + seen.sigterm) {
        hooks.force.run();
      }
    };
  const watch = watching(target, handlerOf);
  target.on(WAKE_SIGNAL, watch.wake);
  return {
    counts: () => countOf(seen),
    arrival: watch.arrival,
    close: () => {
      target.off(WAKE_SIGNAL, watch.wake);
      watch.detach();
    },
  };
}

export interface SupervisorSignals {
  readonly counts: () => Signals;
  readonly personStopped: () => boolean;
  readonly arrival: () => Promise<void>;
  readonly close: () => void;
}

export function listenSupervisorSignals(
  target: SignalTarget,
  onTerm: () => void,
): SupervisorSignals {
  const seen = { sigint: 0, sigterm: 0 };
  const handlerOf =
    (name: SignalName): (() => void) =>
    () => {
      if (name === 'SIGHUP') return;
      if (name === 'SIGINT') {
        seen.sigint += 1;
      } else {
        seen.sigterm += 1;
        if (seen.sigterm === 1) onTerm();
      }
      watch.wake();
    };
  const watch = watching(target, handlerOf);
  return {
    counts: () => countOf(seen),
    personStopped: () => seen.sigint + seen.sigterm > 0,
    arrival: watch.arrival,
    close: () => {
      watch.detach();
      watch.wake();
    },
  };
}

export function ignoreHangups(target: SignalTarget): () => void {
  const ignore = (): void => undefined;
  target.on('SIGHUP', ignore);
  return () => {
    target.off('SIGHUP', ignore);
  };
}
