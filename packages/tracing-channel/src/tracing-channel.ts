import { channel } from 'node:diagnostics_channel';
import type { Channel } from 'node:diagnostics_channel';
import { causeOf, ok, panic, settle, settleSync } from '@better-effect/kernel';
import type { Result, RunContext, RunHook } from '@better-effect/kernel';
import { resolvedFieldsOf } from '@better-effect/kernel/internal';

/**
 * The name of the `TracingChannel` on which each named op is published.
 *
 * @see https://better-effect.dev/api/tracing-channel/TRACING_CHANNEL_NAME
 */
export const TRACING_CHANNEL_NAME = 'better-effect:op';

/**
 * The object that a subscriber gets with each event of one op.
 *
 * @see https://better-effect.dev/api/tracing-channel/TracingChannelContext
 */
export interface TracingChannelContext {
  readonly name: string;
  readonly attempt: number;
  outcome?: Result<unknown, unknown>['kind'];
  result?: unknown;
  error?: unknown;
}

interface Events {
  readonly start: Channel;
  readonly end: Channel;
  readonly asyncStart: Channel;
  readonly asyncEnd: Channel;
  readonly error: Channel;
}

type Ending = Pick<TracingChannelContext, 'outcome' | 'result' | 'error'>;

type Observation = ReturnType<typeof resolvedFieldsOf>;

function openEvent(event: keyof Events): Channel {
  return channel(`tracing:${TRACING_CHANNEL_NAME}:${event}`);
}

function openEvents(): Events {
  return Object.freeze({
    start: openEvent('start'),
    end: openEvent('end'),
    asyncStart: openEvent('asyncStart'),
    asyncEnd: openEvent('asyncEnd'),
    error: openEvent('error'),
  });
}

function isWatched({ start, end, asyncStart, asyncEnd, error }: Events): boolean {
  return [start, end, asyncStart, asyncEnd, error].some((each) => each.hasSubscribers);
}

function manualAttempt(ctx: RunContext): number {
  const read = settleSync(() => (ctx.runHook === undefined ? ctx.attempt : undefined));
  return read.kind === 'ok' ? (read.value ?? 1) : 1;
}

function attemptOf(fields: Observation, ctx: RunContext): number {
  if (fields === undefined) return manualAttempt(ctx);
  return fields === null ? 1 : fields.attempt;
}

function resolvedEnding(result: Result<unknown, unknown>): Ending {
  return result.kind === 'ok'
    ? { outcome: 'ok', result: result.value }
    : { outcome: result.kind, error: causeOf(result) };
}

function rejectedEnding(fields: Observation, cause: unknown): Ending {
  const read = settleSync(() => fields?.aborted(cause));
  const aborted = read.kind === 'ok' && read.value === true;
  return { outcome: aborted ? 'aborted' : 'defect', error: cause };
}

function publishEnding(events: Events, begun: TracingChannelContext, ending: Ending): void {
  const done: TracingChannelContext = { ...begun, ...ending };
  if (ending.outcome !== 'ok') events.error.publish({ ...done });
  events.asyncStart.publish({ ...done });
  events.asyncEnd.publish(done);
}

function publishingHook(events: Events): RunHook {
  return async (name, deps, ctx, next) => {
    if (!isWatched(events)) return next(deps);
    const fields = resolvedFieldsOf(next, ctx);
    const begun: TracingChannelContext = { name, attempt: attemptOf(fields, ctx) };
    events.start.publish({ ...begun });
    const pending = settle(async () => ok(await next(deps)))(deps, {});
    events.end.publish({ ...begun });
    const settled = await pending;
    const captured = settled.kind === 'ok' ? settled.value : settled;
    if (captured.kind === 'ok') {
      publishEnding(events, begun, resolvedEnding(captured.value));
      return captured.value;
    }
    const cause = causeOf(captured);
    publishEnding(events, begun, rejectedEnding(fields, cause));
    return panic(cause);
  };
}

/**
 * Makes the context field whose run hook publishes each named op on the Node.js `TracingChannel`.
 *
 * @see https://better-effect.dev/api/tracing-channel/tracingChannel
 */
export function tracingChannel(): Required<Pick<RunContext, 'runHook'>> {
  return { runHook: publishingHook(openEvents()) };
}
