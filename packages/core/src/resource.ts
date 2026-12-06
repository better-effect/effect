import { NamedError, err, op, ok, scope, settle } from '@better-effect/kernel';
import {
  NEVER_ABORTED_SIGNAL,
  checkMs,
  invoke,
  isAborted,
  reportEnding,
  resolveContext,
} from '@better-effect/kernel/internal';
import type {
  Clock,
  Ok,
  Op,
  OpResult,
  Resource,
  ResourceOptions,
  Result,
  RunContext,
} from '@better-effect/kernel';

export const DEFAULT_RELEASE_DEADLINE_MS = 30000;
export const INVALID_RELEASE_DEADLINE_MESSAGE =
  'resource needs a releaseDeadline of 0 or more milliseconds (not NaN)';

class ReleaseDeadlineError extends NamedError('ReleaseDeadlineError')<{
  readonly ms: number;
  readonly message: string;
}> {}

type Ending = Result<unknown, unknown>;
type Release = (value: unknown) => void | PromiseLike<void>;

function deadlineOf(ms: number): Op<never, ReleaseDeadlineError> {
  return op<{ readonly errors: ReleaseDeadlineError }>('release-deadline')(async (ctx) => {
    await ctx.sleep(ms);
    return ctx.fail(
      new ReleaseDeadlineError({
        ms,
        message: `release did not finish within ${String(ms)} ms`,
      }),
    );
  });
}

function releasing(release: Release, value: unknown): Op<undefined, never, unknown> {
  return async () => {
    await release(value);
    return ok(undefined);
  };
}

async function endingOf(
  target: Op<unknown, unknown, unknown>,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<Ending> {
  const settled = await invoke(settle(target), deps, ctx);
  return (settled as Ok<Ending>).value;
}

async function raise(ending: Ending): Promise<OpResult<unknown, unknown>> {
  return invoke(async () => Promise.resolve(ending), undefined, undefined);
}

function valueOf(ending: Exclude<Ending, { readonly kind: 'ok' }>): unknown {
  switch (ending.kind) {
    case 'failure':
      return ending.error;
    case 'defect':
      return ending.defect;
    case 'aborted':
      return ending.reason;
    default:
      return ending satisfies never;
  }
}

function forwardEnding(ctx: RunContext | undefined, ending: Ending): void {
  if (ending.kind === 'ok') {
    return;
  }
  const caller = ctx?.signal;
  if (ending.kind !== 'failure' && isAborted(caller)) {
    reportEnding(ctx, { kind: 'defect', value: valueOf(ending), errors: [caller?.reason] });
    return;
  }
  const errors = ending.errors ?? [];
  if (errors.length > 0) {
    reportEnding(ctx, { kind: ending.kind, value: valueOf(ending), errors });
  }
}

async function boundedEnding(
  release: Release,
  value: unknown,
  deadline: number,
  clock: Clock,
): Promise<Ending> {
  const running = endingOf(releasing(release, value), undefined, undefined);
  if (deadline === Infinity) {
    return running;
  }
  const waited = await invoke(
    scope<Ending, ReleaseDeadlineError>(async (timers) => {
      const timer = timers.spawn(deadlineOf(deadline));
      return Promise.race([running, timer.done]);
    }),
    {},
    { clock },
  );
  return waited.kind === 'ok' ? waited.value : { kind: 'defect', defect: waited.error };
}

async function runResource(
  acquire: Op<unknown, unknown, unknown>,
  release: Release,
  deadline: number,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  checkMs(deadline, INVALID_RELEASE_DEADLINE_MESSAGE);
  const resolved = resolveContext(ctx);
  const { signal } = resolved;
  signal.throwIfAborted();
  const acquired = await endingOf(acquire, deps, { ...ctx, signal: NEVER_ABORTED_SIGNAL });
  if (acquired.kind === 'defect' || acquired.kind === 'aborted') {
    forwardEnding(ctx, acquired);
    return raise(acquired);
  }
  if (acquired.kind === 'failure') {
    signal.throwIfAborted();
    forwardEnding(ctx, acquired);
    return err(acquired.error);
  }
  const { value } = acquired;
  if (isAborted(signal)) {
    const ending = await boundedEnding(release, value, deadline, resolved.clock);
    forwardEnding(ctx, ending);
    await raise(ending);
    signal.throwIfAborted();
  }
  let disposal: Promise<void> | undefined;
  const dispose = async (): Promise<void> => {
    disposal ??= (async () => {
      const abortedBefore = isAborted(signal);
      await raise(await boundedEnding(release, value, deadline, resolved.clock));
      if (!abortedBefore) {
        signal.throwIfAborted();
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
  release: Release,
  options?: ResourceOptions,
): Op<unknown, unknown, unknown> {
  return async (deps: unknown, ctx?: RunContext) =>
    runResource(
      acquire,
      release,
      options?.releaseDeadline ?? DEFAULT_RELEASE_DEADLINE_MS,
      deps,
      ctx,
    );
}
