import { invoke, runReturned } from '@better-effect/kernel/internal';
import type { OpResult } from '@better-effect/kernel';
import type { Handlers, Ok, Op, Recovered, RunContext, UnknownTags } from '@better-effect/kernel';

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

async function handled(
  failed: Exclude<OpResult<unknown, unknown>, Ok<unknown>>,
  handlers: object,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  const tag = tagOf(failed.error);
  if (tag === undefined || !Object.hasOwn(handlers, tag)) {
    return failed;
  }
  const handler: unknown = Reflect.get(handlers, tag);
  if (!isHandler(handler)) {
    return failed;
  }
  ctx?.signal?.throwIfAborted();
  return runReturned(handler(failed.error), deps, ctx);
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
    const settled = await invoke(op, deps, ctx);
    return settled.kind === 'ok' ? settled : handled(settled, handlers, deps, ctx);
  };
}
