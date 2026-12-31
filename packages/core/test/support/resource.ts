import { op } from '../../../kernel/src/op.ts';
import type { Op, OpContext, Resource } from '../../../kernel/src/types.ts';
import { deferred } from '../../../kernel/test/support/deferred.ts';
import type { Deferred } from '../../../kernel/test/support/deferred.ts';
import { spy } from '../../../kernel/test/support/ops.ts';
import type { Spy } from '../../../kernel/test/support/ops.ts';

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

export function usingBlock<T, A>(
  res: Op<Resource<T>, unknown>,
  body: (value: T, ctx: Ctx) => A | PromiseLike<A>,
): Op<A, unknown> {
  return op<{ errors: unknown }>('using-block')(async (ctx) => {
    await using held = await ctx.use(res);
    return await body(held.value, ctx);
  });
}

export function twoResources(
  first: Op<Resource<Handle>, unknown>,
  second: Op<Resource<Handle>, unknown>,
  body: (ctx: Ctx) => unknown,
): Op<unknown, unknown> {
  return op<{ errors: unknown }>('two-resources')(async (ctx) => {
    await using firstHeld = await ctx.use(first);
    keep(firstHeld);
    await using secondHeld = await ctx.use(second);
    keep(secondHeld);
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
