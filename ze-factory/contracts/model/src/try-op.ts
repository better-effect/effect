import { ok, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export type Tried<A, E> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: E };

export function tried<A, E>(source: Op<A, E>): Op<Tried<A, E>> {
  return op('tried')(async (ctx) => {
    const settled = await ctx.use(settle(source));
    switch (settled.kind) {
      case 'ok':
        return { ok: true, value: settled.value } satisfies Tried<A, E>;
      case 'failure':
        return { ok: false, error: settled.error } satisfies Tried<A, E>;
      case 'defect':
        return panic(settled.defect);
      case 'aborted':
        return panic(settled.reason);
      default:
        return settled satisfies never;
    }
  });
}

export function valueOp<A>(value: A): Op<A> {
  return async () => Promise.resolve(ok(value));
}
