import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, isUnsent, postOnce, TrackerError } from '@better-effect/zf-model';
import type { EffectDeps, EffectEnd } from './effect-types.ts';

function heldOf(error: unknown): TrackerError | undefined {
  return error instanceof TrackerError && isUnsent(error) && error.class === 'rate-limited'
    ? error
    : undefined;
}

export function notifyOwner(
  tracker: EffectDeps['tracker'],
  issue: number,
  text: string,
): Op<TrackerError | undefined> {
  return op('notify-owner')(async (ctx) => {
    const said = await ctx.use(
      attempt(postOnce(tracker.comments(issue), tracker.postComment(issue, text), text)),
    );
    const held = said.kind === 'failed' ? heldOf(said.error) : undefined;
    if (held !== undefined) return held;
    const labelled = await ctx.use(attempt(tracker.addLabel(issue, 'wait:owner')));
    return labelled.kind === 'failed' ? heldOf(labelled.error) : undefined;
  });
}

export function heldNotice(index: number, held: TrackerError): EffectEnd {
  return {
    kind: 'kept',
    index,
    cause: held.class,
    retry: undefined,
    stop: undefined,
    retryAfterMs: held.retryAfterMs,
  };
}
