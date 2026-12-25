import type { FailureClass } from '@better-effect/zf-model';
import type { Gathered } from './effect-gather.ts';
import { retryLine } from './effect-retry.ts';
import type { EffectDeps, EffectEnd } from './effect-types.ts';

export interface Unreadable {
  readonly unreadable: FailureClass;
  readonly detail: string;
  readonly retryAfterMs?: number | undefined;
}

const TRANSIENT: readonly FailureClass[] = Object.freeze(['outage', 'rate-limited']);

export function isUnreadable(read: Gathered | Unreadable): read is Unreadable {
  return 'unreadable' in read;
}

export function isTransient(cls: FailureClass): boolean {
  return TRANSIENT.includes(cls);
}

export function snapshotCauseOf(cls: FailureClass): string {
  return cls === 'rate-limited' ? cls : 'snapshot-unreadable';
}

export function unreadableEnd(
  d: EffectDeps,
  index: number,
  read: Unreadable,
  wrote: boolean,
): EffectEnd {
  const cause = snapshotCauseOf(read.unreadable);
  const { detail, retryAfterMs } = read;
  if (isTransient(read.unreadable)) {
    const budget = d.budgets[read.unreadable];
    return {
      kind: 'kept',
      index,
      cause,
      retry: retryLine(read.unreadable, 'gather', budget, budget),
      stop: undefined,
      detail,
      retryAfterMs,
    };
  }
  return {
    kind: wrote ? 'failed' : 'failed-no-write',
    index,
    cause,
    retry: undefined,
    stop: undefined,
    detail,
  };
}
