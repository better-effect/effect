// resource: pairs an acquisition with its release; the value is handed out as an async disposable.
import { NEVER_ABORTED_SIGNAL, resolveContext } from './internal/context.ts';
import type { ResolvedContext } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { invoke } from './internal/invoke.ts';
import { ok } from './result.ts';
import type { OpResult } from './result.ts';
import type { Op, Resource, ResourceOptions, RunContext } from './types.ts';

export const DEFAULT_RELEASE_DEADLINE_MS = 30000;
export const INVALID_RELEASE_DEADLINE_MESSAGE =
  'resource needs a releaseDeadline of 0 or more milliseconds (not NaN)';

// Read through a function so the flag is re-read after the awaits (it may have changed meanwhile).
function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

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
  options: ResourceOptions | undefined,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  const deadline = options?.releaseDeadline ?? DEFAULT_RELEASE_DEADLINE_MS;
  if (Number.isNaN(deadline) || deadline < 0) {
    throw new RangeError(INVALID_RELEASE_DEADLINE_MESSAGE);
  }
  const resolved = resolveContext(ctx);
  const { signal } = resolved;
  if (signal.aborted) {
    throw signal.reason;
  }
  let acquired: OpResult<unknown, unknown>;
  try {
    acquired = await invoke(acquire, deps, { ...ctx, signal: NEVER_ABORTED_SIGNAL });
  } catch (thrown) {
    if (isAborted(signal)) {
      reportEnding(ctx, { kind: 'defect', value: thrown, errors: [signal.reason] });
    }
    throw thrown;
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
      reportEnding(ctx, { kind: 'defect', value: thrown, errors: [signal.reason] });
      throw thrown;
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
  return (deps: unknown, ctx?: RunContext) => runResource(acquire, release, options, deps, ctx);
}
