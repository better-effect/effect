import { invoke } from '@better-effect/kernel/internal';
import { runReturned } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type { Handlers, Op, Recovered, RunContext, UnknownTags } from '@better-effect/kernel';

function tagOf(error: unknown): string | undefined {
  if ((typeof error !== 'object' && typeof error !== 'function') || error === null) {
    return undefined;
  }
  const tag: unknown = (error as { readonly name?: unknown }).name;
  return typeof tag === 'string' ? tag : undefined;
}

export function recover<A, E, R, H extends Handlers<E>>(
  op: Op<A, E, R>,
  handlers: H,
  ..._unknownTags: UnknownTags<E, H>
): NoInfer<Recovered<Op<A, E, R>, H>> {
  _unknownTags satisfies readonly unknown[];
  const run = async (deps: unknown, ctx?: RunContext): Promise<OpResult<unknown, unknown>> => {
    const r = await invoke(op as unknown as Op<unknown, unknown, unknown>, deps, ctx);
    if (r.kind === 'ok') {
      return r;
    }
    const tag = tagOf(r.error);
    if (tag === undefined || !Object.hasOwn(handlers, tag)) {
      return r;
    }
    const handler: unknown = (handlers as Record<string, unknown>)[tag];
    if (typeof handler !== 'function') {
      return r;
    }
    ctx?.signal?.throwIfAborted();
    return runReturned((handler as (error: unknown) => unknown)(r.error), deps, ctx);
  };
  return run as unknown as Recovered<Op<A, E, R>, H>;
}
