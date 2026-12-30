import { DEFAULT_CLOCK } from '../clock.ts';
import { DEFAULT_ATTEMPT, DEFAULT_RANDOM, DEFAULT_SIGNAL } from '../defaults.ts';
import { panic } from '../panic.ts';
import { settleSync } from '../settle-sync.ts';
import type { Clock, RunContext } from '../types.ts';
import type { Cancellation } from './cancellation.ts';

export interface ResolvedContext extends RunContext {
  readonly signal: AbortSignal;
  readonly clock: Clock;
  readonly random: () => number;
  readonly attempt: number;
}

function wholeAttempt(ctx: RunContext | undefined): number {
  const attempt = ctx?.attempt ?? DEFAULT_ATTEMPT;
  if (!Number.isInteger(attempt) || attempt < 1) {
    return panic(new RangeError('attempt must be a whole number of 1 or more'));
  }
  return attempt;
}

export function resolveContext(ctx?: RunContext): ResolvedContext {
  return {
    ...ctx,
    signal: ctx?.signal ?? DEFAULT_SIGNAL,
    clock: ctx?.clock ?? DEFAULT_CLOCK,
    random: ctx?.random ?? DEFAULT_RANDOM,
    attempt: wholeAttempt(ctx),
  };
}

export function checkMs(ms: number, message: string): void {
  if (Number.isNaN(ms) || ms < 0) {
    return panic(new RangeError(message));
  }
}

export function monotonicNow(clock: Clock): number {
  return clock.monotonic === undefined ? clock.now() : clock.monotonic();
}

export function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

export function linkAbort(
  parent: AbortSignal | undefined,
  child: Pick<Cancellation, 'abort'>,
): () => void {
  if (parent === undefined) {
    return () => undefined;
  }
  if (parent.aborted) {
    child.abort(parent.reason);
    return () => undefined;
  }
  const followed = AbortSignal.any([parent]);
  const source = new WeakRef(parent);
  const onAbort = (): void => {
    child.abort((source.deref() ?? followed).reason);
  };
  followed.addEventListener('abort', onAbort, { once: true });
  return () => {
    followed.removeEventListener('abort', onAbort);
  };
}

export function onAborted(signal: AbortSignal | undefined, callback: () => void): () => void {
  if (signal === undefined) {
    return () => undefined;
  }
  const stop = (): void => {
    signal.removeEventListener('abort', listener);
  };
  const listener = (): void => {
    if (!signal.aborted) {
      return;
    }
    stop();
    callback();
  };
  if (signal.aborted) {
    callback();
    return stop;
  }
  const added = settleSync(() => {
    signal.addEventListener('abort', listener);
  });
  if (added.kind === 'defect') {
    stop();
    return panic(added.defect);
  }
  return stop;
}
