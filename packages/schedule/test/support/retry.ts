import { NamedError, run, scope, unreachable } from '@better-effect/core';
import type { Clock, Op, Result } from '@better-effect/core';

export const LONG_RUN_TIMEOUT_MS = 20_000;
export const REAL_SLEEP_SLACK_MS = 1;

export interface Fail {
  readonly name: 'Fail';
  readonly n: number;
}
export function fail(n: number): Fail {
  return { name: 'Fail', n };
}

export interface Throttled {
  readonly name: 'Throttled';
  readonly retryAfter: unknown;
}
export function throttled(retryAfter: unknown): Throttled {
  return { name: 'Throttled', retryAfter };
}

export class SourceDown extends NamedError('SourceDown') {}
export class Busy extends NamedError('Busy') {}
export class Other extends NamedError('Other') {}
export type Tagged3 = SourceDown | Busy | Other;

export interface Seen {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt?: number;
  readonly error?: unknown;
  readonly value?: unknown;
  random: () => number;
}

export function project(info: Seen): Record<string, unknown> {
  return 'error' in info
    ? { attempt: info.attempt, elapsed: info.elapsed, error: info.error }
    : { attempt: info.attempt, elapsed: info.elapsed, value: info.value };
}

export interface Abortable<A, E> {
  abort: (reason: unknown) => void;
  start: () => Promise<Result<A, E>>;
}

export function abortable<A, E>(target: Op<A, E>, clock?: Clock): Abortable<A, E> {
  let abort: (reason: unknown) => void = () => {
    unreachable('abortable was aborted before it started');
  };
  const host = scope<Result<A, E>, E>(
    async (children) => {
      let drained: Promise<void> | undefined;
      abort = (reason) => {
        drained = children.abort(reason);
      };
      const result = await children.spawn(target).done;
      await drained;
      return result;
    },
    { onExit: 'abort' },
  );
  return {
    abort: (reason: unknown): void => {
      abort(reason);
    },
    start: async (): Promise<Result<A, E>> => {
      const outer = await run(host, {}, clock === undefined ? {} : { clock });
      return outer.kind === 'ok' ? outer.value : outer;
    },
  };
}

export interface ListenerCount {
  open: () => number;
  watch: (signal: AbortSignal) => void;
}

export function listenerCount(): ListenerCount {
  let adds = 0;
  let removes = 0;
  return {
    open: (): number => adds - removes,
    watch: (signal: AbortSignal): void => {
      const add = signal.addEventListener.bind(signal);
      const remove = signal.removeEventListener.bind(signal);
      Object.defineProperty(signal, 'addEventListener', {
        value: (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions,
        ) => {
          if (type === 'abort') adds += 1;
          add(type, listener, options);
        },
      });
      Object.defineProperty(signal, 'removeEventListener', {
        value: (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | EventListenerOptions,
        ) => {
          if (type === 'abort') removes += 1;
          remove(type, listener, options);
        },
      });
    },
  };
}
