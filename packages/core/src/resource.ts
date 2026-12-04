// resource: pairs an acquisition with its release; the value is handed out as an async disposable.
import { NEVER_ABORTED_SIGNAL, checkMs, isAborted, resolveContext } from '@better-effect/kernel';
import type { ResolvedContext } from '@better-effect/kernel';
import { rethrowDefect } from '@better-effect/kernel';
import { invoke } from '@better-effect/kernel';
import { ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type { Op, Resource, ResourceOptions, RunContext } from '@better-effect/kernel';

export const DEFAULT_RELEASE_DEADLINE_MS = 30000;
export const INVALID_RELEASE_DEADLINE_MESSAGE =
  'resource needs a releaseDeadline of 0 or more milliseconds (not NaN)';

// The release is never cut short: past the deadline the run moves on with a defect while the release keeps going on its own.
async function bounded(
  release: () => void | PromiseLike<void>,
  deadline: number,
  ctx: ResolvedContext,
): Promise<void> {
  const running = (async () => release())();
  if (deadline === Infinity) {
    await running;
    return;
  }
  const timer = new AbortController();
  const expired = ctx.clock.sleep(deadline, { signal: timer.signal }).then(() => {
    running.catch(() => undefined);
    throw new Error(`release did not finish within ${String(deadline)} ms`);
  });
  try {
    await Promise.race([running, expired]);
  } finally {
    timer.abort();
    expired.catch(() => undefined);
  }
}

async function runResource(
  acquire: Op<unknown, unknown, unknown>,
  release: (value: unknown) => void | PromiseLike<void>,
  deadline: number,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  checkMs(deadline, INVALID_RELEASE_DEADLINE_MESSAGE);
  const resolved = resolveContext(ctx);
  const { signal } = resolved;
  if (signal.aborted) {
    throw signal.reason;
  }
  let acquired: OpResult<unknown, unknown>;
  try {
    acquired = await invoke(acquire, deps, { ...ctx, signal: NEVER_ABORTED_SIGNAL });
  } catch (thrown) {
    rethrowDefect(ctx, thrown);
  }
  if (acquired.kind !== 'ok') {
    if (isAborted(signal)) {
      throw signal.reason;
    }
    return acquired;
  }
  const { value } = acquired;
  if (isAborted(signal)) {
    try {
      await bounded(() => release(value), deadline, resolved);
    } catch (thrown) {
      rethrowDefect(ctx, thrown);
    }
    throw signal.reason;
  }
  let disposal: Promise<void> | undefined;
  const dispose = (): Promise<void> => {
    disposal ??= (async () => {
      const abortedBefore = isAborted(signal);
      await bounded(() => release(value), deadline, resolved);
      // An abort that arrived while the release ran ends the op aborted, after the release completed.
      if (!abortedBefore && isAborted(signal)) {
        throw signal.reason;
      }
    })();
    return disposal;
  };
  return ok({ value, [Symbol.asyncDispose]: dispose });
}

export function resource<T, E, R>(
  acquire: Op<T, E, R>,
  release: (value: T) => void | PromiseLike<void>,
  options?: ResourceOptions,
): Op<Resource<T>, E, R>;
export function resource(
  acquire: Op<unknown, unknown, unknown>,
  release: (value: unknown) => void | PromiseLike<void>,
  options?: ResourceOptions,
): Op<unknown, unknown, unknown> {
  return (deps: unknown, ctx?: RunContext) =>
    runResource(
      acquire,
      release,
      options?.releaseDeadline ?? DEFAULT_RELEASE_DEADLINE_MS,
      deps,
      ctx,
    );
}
