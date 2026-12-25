import {
  DEFAULT_SIGNAL,
  NamedError,
  ResourceOutsideOp,
  causeOf,
  err,
  op,
  ok,
  panic,
  scope,
  settle,
  settleSync,
} from '@better-effect/kernel';
import {
  cleanupsOf,
  checkMs,
  invoke,
  isAborted,
  reportEnding,
  resolveContext,
} from '@better-effect/kernel/internal';
import type { CleanupList, ResolvedContext } from '@better-effect/kernel/internal';
import { isFunction } from '@better-effect/kernel/guards';
import { okValue } from './ok-value.ts';
import type {
  Clock,
  Op,
  OpResult,
  ResourceOptions,
  Result,
  RunContext,
  RunnableOp,
} from '@better-effect/kernel';

/**
 * The default time in milliseconds that `resource` waits for a release to finish.
 * @see https://better-effect.dev/api/core/DEFAULT_RELEASE_DEADLINE_MS
 */
export const DEFAULT_RELEASE_DEADLINE_MS = 30000;
export const INVALID_RELEASE_DEADLINE_MESSAGE =
  'resource needs a releaseDeadline of 0 or more milliseconds (not NaN)';

export const THENABLE_RESOURCE_MESSAGE =
  'the resource value has a then member and would be adopted as a promise: wrap it in a plain object, for example { query }';

export class ThenableResource extends NamedError('ThenableResource')<{
  readonly message: string;
}> {
  constructor() {
    super({ message: THENABLE_RESOURCE_MESSAGE });
  }
}

type ThenableRefusal =
  'resource: the value has a then member and would be adopted as a promise: wrap it in a plain object, for example { query }';

class ResourceReleaseTimeoutError extends NamedError('ResourceReleaseTimeoutError')<{
  readonly ms: number;
  readonly message: string;
}> {}

type Ending = Result<unknown, unknown>;
type Release = (value: unknown) => void | PromiseLike<void>;

function deadlineOf(ms: number): Op<never, ResourceReleaseTimeoutError> {
  return op<{ readonly errors: ResourceReleaseTimeoutError }>('release-deadline')(async (ctx) => {
    await ctx.sleep(ms);
    return ctx.fail(
      new ResourceReleaseTimeoutError({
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
  target: RunnableOp,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<Ending> {
  return okValue(await invoke(settle(target), deps, ctx));
}

async function raise(ending: Ending): Promise<OpResult<unknown, unknown>> {
  return invoke(async () => Promise.resolve(ending), undefined, undefined);
}

function forwardEnding(ctx: RunContext | undefined, ending: Ending): void {
  if (ending.kind === 'ok') {
    return;
  }
  const caller = ctx?.signal;
  if (ending.kind !== 'failure' && isAborted(caller)) {
    reportEnding(ctx, { kind: 'defect', value: causeOf(ending), errors: [caller?.reason] });
    return;
  }
  const errors = ending.errors ?? [];
  if (errors.length > 0) {
    reportEnding(ctx, { kind: ending.kind, value: causeOf(ending), errors });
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
    scope<Ending, ResourceReleaseTimeoutError>(async (timers) => {
      const timer = timers.spawn(deadlineOf(deadline));
      return Promise.race([running, timer.done]);
    }),
    {},
    { clock },
  );
  return waited.kind === 'ok' ? waited.value : { kind: 'defect', defect: waited.error };
}

function liveList(ctx: RunContext | undefined): CleanupList | undefined {
  const list = cleanupsOf(ctx);
  return list?.isOpen() === true ? list : undefined;
}

function thenRefusalOf(value: unknown): unknown {
  const readable = value !== null && (typeof value === 'object' || typeof value === 'function');
  if (!readable) {
    return undefined;
  }
  const read = settleSync((): unknown => Reflect.get(value, 'then'));
  if (read.kind === 'defect') {
    return read.defect;
  }
  return isFunction(read.value) ? new ThenableResource() : undefined;
}

async function refusedEnd(
  defect: unknown,
  release: Release,
  value: unknown,
  deadline: number,
  resolved: ResolvedContext,
  ctx: RunContext | undefined,
): Promise<never> {
  const ending = await boundedEnding(release, value, deadline, resolved.clock);
  if (ending.kind !== 'ok') {
    reportEnding(ctx, { kind: 'defect', value: defect, errors: [causeOf(ending)] });
  }
  return panic(defect);
}

async function lateRelease(
  release: Release,
  value: unknown,
  deadline: number,
  resolved: ResolvedContext,
  ctx: RunContext | undefined,
  signal: AbortSignal,
): Promise<never> {
  const ending = await boundedEnding(release, value, deadline, resolved.clock);
  if (ending.kind !== 'ok') {
    forwardEnding(ctx, ending);
    await raise(ending);
  }
  signal.throwIfAborted();
  return panic(new ResourceOutsideOp());
}

async function failedAcquire(
  acquired: Ending,
  signal: AbortSignal,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  if (acquired.kind === 'failure') {
    signal.throwIfAborted();
    forwardEnding(ctx, acquired);
    return err(acquired.error);
  }
  forwardEnding(ctx, acquired);
  return raise(acquired);
}

async function runResource(
  acquire: RunnableOp,
  release: Release,
  deadline: number,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  checkMs(deadline, INVALID_RELEASE_DEADLINE_MESSAGE);
  const resolved = resolveContext(ctx);
  const { signal } = resolved;
  signal.throwIfAborted();
  const cleanups = liveList(ctx);
  if (cleanups === undefined) {
    return panic(new ResourceOutsideOp());
  }
  const acquired = await endingOf(acquire, deps, { ...ctx, signal: DEFAULT_SIGNAL });
  if (acquired.kind !== 'ok') {
    return failedAcquire(acquired, signal, ctx);
  }
  const { value } = acquired;
  if (isAborted(signal)) {
    const ending = await boundedEnding(release, value, deadline, resolved.clock);
    forwardEnding(ctx, ending);
    await raise(ending);
    signal.throwIfAborted();
  }
  const refusal = thenRefusalOf(value);
  if (refusal !== undefined) {
    return refusedEnd(refusal, release, value, deadline, resolved, ctx);
  }
  if (!cleanups.push(async () => boundedEnding(release, value, deadline, resolved.clock))) {
    return lateRelease(release, value, deadline, resolved, ctx, signal);
  }
  return ok(value);
}

/**
 * Acquires a value and pairs it with a release that runs when the resource is disposed.
 * @see https://better-effect.dev/api/core/resource
 */
export function resource<T, E, R>(
  acquire: [T] extends [never]
    ? Op<T, E, R>
    : 0 extends 1 & T
      ? Op<T, E, R>
      : T extends { readonly then: unknown }
        ? ThenableRefusal
        : Op<T, E, R>,
  release: (value: T) => void | PromiseLike<void>,
  options?: ResourceOptions,
): Op<T, E, R>;
export function resource(
  acquire: RunnableOp,
  release: Release,
  options?: ResourceOptions,
): RunnableOp {
  const releaseDeadline = options?.releaseDeadline ?? DEFAULT_RELEASE_DEADLINE_MS;
  return async (deps: unknown, ctx?: RunContext) =>
    runResource(acquire, release, releaseDeadline, deps, ctx);
}
