import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export type Attempt<A, E> =
  | { readonly kind: 'ok'; readonly value: A }
  | { readonly kind: 'failed'; readonly error: E };

export function attempt<A, E>(source: Op<A, E>): Op<Attempt<A, E>> {
  return op('attempt')(async (ctx) => {
    const result = await ctx.use(asResult(source));
    switch (result.kind) {
      case 'ok':
        return { kind: 'ok', value: result.value };
      case 'failure':
        return { kind: 'failed', error: result.error };
      case 'defect':
      case 'aborted':
        return panic(causeOf(result));
      default:
        return result satisfies never;
    }
  });
}
