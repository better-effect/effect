import { causeOf, err, ok, panic } from '@better-effect/core';
import type { Err, Ok, Result, RunContext } from '@better-effect/core';
import type { MemoKey } from './memo.ts';

export function deliver<A, E>(outcome: Result<A, E>): Ok<A> | Err<E> {
  if (outcome.kind === 'ok') return ok(outcome.value);
  if (outcome.kind === 'failure') return err(outcome.error);
  return panic(causeOf(outcome));
}

export function loadContext(ctx: RunContext | undefined): RunContext {
  return {
    ...(ctx?.clock === undefined ? {} : { clock: ctx.clock }),
    ...(ctx?.random === undefined ? {} : { random: ctx.random }),
  };
}

export function isMemoKey(value: unknown): value is MemoKey {
  const kind = typeof value;
  if (kind === 'undefined') return value === undefined;
  if (kind === 'string' || kind === 'number' || kind === 'bigint' || kind === 'boolean') {
    return true;
  }
  return value === null;
}

export function rejectedKind(key: unknown): string {
  const kind = typeof key;
  return kind === 'undefined' ? 'object' : kind;
}
