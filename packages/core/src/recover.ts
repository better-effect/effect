import { ok } from '@better-effect/kernel';
import { invoke } from '@better-effect/kernel/internal';
import type { OpResult } from '@better-effect/kernel';
import type {
  Handlers,
  Ok,
  Op,
  Recovered,
  RunContext,
  RunnableOp,
  UnknownTags,
  ValueHandlers,
} from '@better-effect/kernel';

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
  return ok(await handler(failed.error));
}

/**
 * Handles the failures of an op by error name and returns the value of the matching handler.
 * @see https://better-effect.dev/api/core/recover
 */
export function recover<A, E, R, H extends Handlers<E>>(
  op: Op<A, E, R>,
  handlers: H & ValueHandlers<H>,
  ..._unknownTags: UnknownTags<E, H>
): NoInfer<Recovered<Op<A, E, R>, H>>;
export function recover(op: RunnableOp, handlers: object): RunnableOp {
  return async (deps: unknown, ctx?: RunContext): Promise<OpResult<unknown, unknown>> => {
    const settled = await invoke(op, deps, ctx);
    return settled.kind === 'ok' ? settled : handled(settled, handlers, ctx);
  };
}
