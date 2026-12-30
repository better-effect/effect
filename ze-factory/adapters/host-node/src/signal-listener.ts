import process from 'node:process';
import { onAborted } from '@better-effect/kernel/internal';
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
  readonly arrival: (signal?: AbortSignal, ready?: () => boolean) => Promise<void>;
  readonly wake: () => void;
  readonly detach: () => void;
}

function watching(target: SignalTarget, handlerOf: (name: SignalName) => () => void): Watch {
  const waiting = new Set<() => void>();
  let closed = false;
  const handlers = new Map<SignalName, () => void>();
  for (const name of WATCHED_SIGNALS) {
    const handler = handlerOf(name);
    handlers.set(name, handler);
    target.on(name, handler);
  }
  return {
    arrival: async (signal, ready) => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      const finish = (): void => {
        waiting.delete(check);
        resolve(undefined);
      };
      const check = (): void => {
        if (closed || ready === undefined || ready()) {
          unsubscribe();
          finish();
        }
      };
      waiting.add(check);
      const unsubscribe = onAborted(signal, finish);
      if (closed || ready !== undefined) check();
      return promise;
    },
    wake: () => {
      for (const check of waiting) check();
    },
    detach: () => {
      closed = true;
      for (const check of waiting) check();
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
  readonly arrival: (signal: AbortSignal) => Promise<void>;
  readonly termination: (signal: AbortSignal) => Promise<void>;
  readonly close: () => void;
}

export function listenSupervisorSignals(target: SignalTarget): SupervisorSignals {
  const seen = { sigint: 0, sigterm: 0 };
  const handlerOf =
    (name: SignalName): (() => void) =>
    () => {
      if (name === 'SIGHUP') return;
      if (name === 'SIGINT') {
        seen.sigint += 1;
      } else {
        seen.sigterm += 1;
      }
      watch.wake();
    };
  const watch = watching(target, handlerOf);
  const personStopped = (): boolean => seen.sigint + seen.sigterm > 0;
  return {
    counts: () => countOf(seen),
    personStopped,
    arrival: async (signal) => watch.arrival(signal, personStopped),
    termination: async (signal) => watch.arrival(signal, () => seen.sigterm > 0),
    close: watch.detach,
  };
}

export function ignoreHangups(target: SignalTarget): () => void {
  const ignore = (): void => undefined;
  target.on('SIGHUP', ignore);
  return () => {
    target.off('SIGHUP', ignore);
  };
}
