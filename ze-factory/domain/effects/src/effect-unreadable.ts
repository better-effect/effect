import type { FailureClass } from '@better-effect/zf-model';
import type { Gathered } from './effect-gather.ts';
import { retryLine } from './effect-retry.ts';
import type { EffectDeps, EffectEnd } from './effect-types.ts';

export interface Unreadable {
  readonly unreadable: FailureClass;
  readonly detail?: string;
}

const TRANSIENT: readonly FailureClass[] = Object.freeze(['outage', 'rate-limited']);

export function isUnreadable(read: Gathered | Unreadable): read is Unreadable {
  return 'unreadable' in read;
}

export function isTransient(cls: FailureClass): boolean {
  return TRANSIENT.includes(cls);
}

export function unreadableDetail(read: Unreadable): string {
  const text = read.detail ?? '';
  return text === '' ? read.unreadable : `${read.unreadable}: ${text}`;
}

export function unreadableEnd(
  d: EffectDeps,
  index: number,
  read: Unreadable,
  wrote: boolean,
): EffectEnd {
  const cause = 'snapshot-unreadable';
  const detail = unreadableDetail(read);
  if (isTransient(read.unreadable)) {
    const budget = d.budgets[read.unreadable];
    return {
      kind: 'kept',
      index,
      cause,
      retry: retryLine(read.unreadable, 'gather', budget, budget),
      stop: undefined,
      detail,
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
