import { notImplemented } from '@better-effect/kernel';
import type { Result, RunContext } from '@better-effect/kernel';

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

/**
 * Makes the context field whose run hook publishes each named op on the Node.js `TracingChannel`.
 *
 * @see https://better-effect.dev/api/tracing-channel/tracingChannel
 */
export function tracingChannel(): Required<Pick<RunContext, 'runHook'>> {
  return notImplemented();
}
