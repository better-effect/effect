import process from 'node:process';
import type { SignalPort, Signals } from '@better-effect/zf-ports';

export type SignalName = 'SIGINT' | 'SIGTERM' | 'SIGHUP';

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

export function listenSignals(
  target: SignalTarget = process,
  hooks: SignalHooks = {},
): SignalListener {
  const seen = { sigint: 0, sigterm: 0 };
  let waiting: (() => void)[] = [];
  let hangupSaid = false;
  const handlers = new Map<SignalName, () => void>();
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
      const wake = waiting;
      waiting = [];
      for (const resolve of wake) resolve();
      if (hooks.force?.after === seen.sigint + seen.sigterm) {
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
  let waiting: (() => void)[] = [];
  const handlers = new Map<SignalName, () => void>();
  const wake = (): void => {
    const now = waiting;
    waiting = [];
    for (const resolve of now) resolve();
  };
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
      wake();
    };
  for (const name of WATCHED_SIGNALS) {
    const handler = handlerOf(name);
    handlers.set(name, handler);
    target.on(name, handler);
  }
  return {
    counts: (): Signals => ({ sigint: seen.sigint, sigterm: seen.sigterm }),
    personStopped: () => seen.sigint + seen.sigterm > 0,
    arrival: async () =>
      new Promise<void>((resolve) => {
        waiting.push(resolve);
      }),
    close: () => {
      for (const [name, handler] of handlers) target.off(name, handler);
      handlers.clear();
      wake();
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
