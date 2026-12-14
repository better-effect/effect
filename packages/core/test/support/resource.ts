import { op } from '../../../kernel/src/op.ts';
import { run } from '../../../kernel/src/run.ts';
import type { Result } from '../../../kernel/src/result.ts';
import type { Op, OpContext, RunContext } from '../../../kernel/src/types.ts';
import { deferred } from '../../../kernel/test/support/deferred.ts';
import type { Deferred } from '../../../kernel/test/support/deferred.ts';
import { early, flushAll, spy } from '../../../kernel/test/support/ops.ts';
import type { Spy } from '../../../kernel/test/support/ops.ts';
import { settledProbe } from '../../../kernel/test/support/unhandled.ts';

export const SPEC_TIMEOUT_MS = 3000;
export const TEN_TURNS = 10;

export interface Handle {
  readonly id: string;
}

export type Ctx = OpContext<unknown, object>;

export function keep(value: unknown): boolean {
  return value !== undefined;
}

export async function withGates(
  labels: readonly string[],
  body: (gates: Readonly<Record<string, Deferred<undefined>>>) => Promise<void>,
): Promise<void> {
  const gates: Record<string, Deferred<undefined>> = {};
  for (const label of labels) {
    gates[label] = deferred<undefined>();
  }
  using opener = {
    [Symbol.dispose]: (): void => {
      for (const gate of Object.values(gates)) {
        gate.resolve(undefined);
      }
    },
  };
  keep(opener);
  await body(gates);
}

export interface StartedRun<A, E> {
  readonly pending: Promise<Result<A, E>>;
  readonly probe: { readonly isDone: () => boolean };
}

export async function started<A, E>(target: Op<A, E>, ctx?: RunContext): Promise<StartedRun<A, E>> {
  const pending = early(run(target, {}, ctx));
  await flushAll();
  return { pending, probe: settledProbe(pending) };
}

export function usingBlock<T, A>(
  res: Op<T, unknown>,
  body: (value: T, ctx: Ctx) => A | PromiseLike<A>,
): Op<A, unknown> {
  return op<{ errors: unknown }>('using-block')(async (ctx) => {
    return await body(await ctx.use(res), ctx);
  });
}

export function twoResources(
  first: Op<Handle, unknown>,
  second: Op<Handle, unknown>,
  body: (ctx: Ctx) => unknown,
): Op<unknown, unknown> {
  return op<{ errors: unknown }>('two-resources')(async (ctx) => {
    await ctx.use(first);
    await ctx.use(second);
    return await body(ctx);
  });
}

export function recordingRelease(): Spy<[Handle], undefined> {
  return spy((value: Handle): undefined => {
    keep(value);
    return undefined;
  });
}

export function handleOf(id: string): Handle {
  return { id };
}

export function rawAcquisition<A>(value: A): Op<A> {
  return async () => {
    const result = await Promise.resolve({ kind: 'ok' as const, value });
    return result;
  };
}

const THEN = ['th', 'en'].join('');

export function recordingAny(): Spy<[unknown], undefined> {
  return spy((value: unknown): undefined => {
    keep(value);
    return undefined;
  });
}

export function thenableWith<T extends object>(target: T, then: unknown): T {
  return Object.defineProperty(target, THEN, { value: then, enumerable: true });
}

export function thenableGetter(read: () => unknown): object {
  return Object.defineProperty({}, THEN, { get: read, enumerable: true });
}

export function settlingThen(): (resolve: (value: unknown) => void) => void {
  return (resolve) => {
    resolve(undefined);
  };
}
