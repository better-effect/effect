import { op } from '../../../kernel/src/op.ts';
import { AbandonedWork } from '../../../kernel/src/scope.ts';
import { NamedError } from '../../../kernel/src/named-error.ts';
import type { Result } from '../../../kernel/src/result.ts';
import type { Op, RunContext } from '../../../kernel/src/types.ts';
import { unreachable } from '../../../kernel/src/unreachable.ts';
import type { Deferred } from '../../../kernel/test/support/deferred.ts';
import {
  early,
  flushAll,
  settledPlain,
  throwNow,
  untilAborted,
} from '../../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../../kernel/test/support/unhandled.ts';

export const thrownByChild = new Error('child-broke');

export type NoDeps = object;

export class NotFound extends NamedError('NotFound')<{ id: string }> {}
export interface Db {
  readonly query: (sql: string) => string;
}

export function watcher(name: string, log: string[], cleanup?: Promise<unknown>): Op<never> {
  return op(name)<never>(async (ctx) => {
    const thrown = await rejectionOf(untilAborted(ctx.signal));
    log.push(`${name}:aborted`);
    if (cleanup !== undefined) {
      await cleanup;
      log.push(`${name}:cleanup end`);
    }
    return throwNow(thrown);
  });
}

export function stubborn(name: string, gate: Deferred<undefined>): Op<string> {
  return op(name)(async () => {
    await gate.promise;
    return 'late';
  });
}

export function failingAs<E>(name: string, error: E): Op<never, E> {
  return op<{ errors: E }>(name)((ctx) => ctx.fail(error));
}

export function reasonRecorder(name: string, reasons: unknown[]): Op<never> {
  return op(name)<never>(async (ctx) => {
    const thrown = await rejectionOf(untilAborted(ctx.signal));
    reasons.push(thrown);
    return throwNow(thrown);
  });
}

export function sleeper(name: string, ms: number, log: string[], entry: string): Op<string> {
  return op(name)(async (ctx) => {
    await ctx.sleep(ms);
    log.push(entry);
    return entry;
  });
}

export async function started<A, E>(
  target: Op<A, E>,
  ctx?: RunContext,
): Promise<{
  readonly pending: Promise<Result<A, E>>;
  readonly watcher: { readonly isDone: () => boolean };
}> {
  const pending = early(settledPlain(target, ctx));
  await flushAll();
  return { pending, watcher: settledProbe(pending) };
}

export function abandonedOf(outcome: Result<unknown, unknown>): AbandonedWork {
  if (outcome.kind !== 'defect' || !(outcome.defect instanceof AbandonedWork)) {
    return unreachable(`expected an AbandonedWork defect, got ${outcome.kind}`);
  }
  return outcome.defect;
}
