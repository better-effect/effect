import { invoke, runReturned } from '@better-effect/kernel/internal';
import type { OpResult } from '@better-effect/kernel';
import type { Handlers, Op, Recovered, RunContext, UnknownTags } from '@better-effect/kernel';

type Handler = (error: unknown) => unknown;

function tagOf(error: unknown): string | undefined {
  if ((typeof error !== 'object' && typeof error !== 'function') || error === null) {
    return undefined;
  }
  const tag: unknown = Reflect.get(error, 'name');
  return typeof tag === 'string' ? tag : undefined;
}

function isHandler(candidate: unknown): candidate is Handler {
  return typeof candidate === 'function';
}

export function recover<A, E, R, H extends Handlers<E>>(
  op: Op<A, E, R>,
  handlers: H,
  ..._unknownTags: UnknownTags<E, H>
): NoInfer<Recovered<Op<A, E, R>, H>>;
export function recover(
  op: Op<unknown, unknown, unknown>,
  handlers: object,
): Op<unknown, unknown, unknown> {
  return async (deps: unknown, ctx?: RunContext): Promise<OpResult<unknown, unknown>> => {
    const r = await invoke(op, deps, ctx);
    if (r.kind === 'ok') {
      return r;
    }
    const tag = tagOf(r.error);
    if (tag === undefined || !Object.hasOwn(handlers, tag)) {
      return r;
    }
    const handler: unknown = Reflect.get(handlers, tag);
    if (!isHandler(handler)) {
      return r;
    }
    ctx?.signal?.throwIfAborted();
    return runReturned(handler(r.error), deps, ctx);
  };
}
