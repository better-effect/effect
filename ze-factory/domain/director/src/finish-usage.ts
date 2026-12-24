import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  attempt,
  noSessionUsage,
  TELEMETRY_STALE_MS,
  USAGE_RETRY_MS,
} from '@better-effect/zf-model';
import type { StateError, Usage } from '@better-effect/zf-model';
import type { Held } from './finish-common.ts';
import type { FinishDeps } from './finish-types.ts';

export type LateDeps = Pick<
  FinishDeps,
  'clock' | 'log' | 'tracker' | 'usageUnknown' | 'stopping' | 'later'
>;

export interface LateTrace {
  readonly slot: string;
  readonly runId: string;
  readonly commentId: number;
  readonly endedAt: number;
  readonly read: () => Op<Usage>;
  readonly rebuild: (usage: Usage) => string;
}

export function usageOfEnding(
  d: Pick<FinishDeps, 'pricesChecked' | 'usageOf'>,
  held: Held,
  input: { readonly made: boolean; readonly endedAt: number },
): Op<Usage> {
  return input.made
    ? op('finish-usage-made')(async () => Promise.resolve(noSessionUsage(d.pricesChecked)))
    : d.usageOf({
        agentId: held.slot.agentId,
        harness: held.slot.harness,
        model: held.slot.model,
        run: held.run,
        endedAt: input.endedAt,
      });
}

export function waitsForUsage(usage: Usage): boolean {
  return usage.usage === 'no-telemetry';
}

function filled(d: LateDeps, t: LateTrace, usage: Usage): Op<void> {
  return op('finish-usage-filled')(async (ctx) => {
    const edited = await ctx.use(attempt(d.tracker.editComment(t.commentId, t.rebuild(usage))));
    if (edited.kind === 'failed') {
      d.log.event({
        slot: t.slot,
        runId: t.runId,
        event: 'trace-usage-edit-failed',
        detail: { runId: t.runId, why: edited.error.message },
      });
      return;
    }
    d.usageUnknown.delete(t.runId);
    d.log.event({
      slot: t.slot,
      runId: t.runId,
      event: 'trace-usage-filled',
      detail: {
        runId: t.runId,
        tokens: usage.tokens === 'unknown' ? null : usage.tokens,
        cost: typeof usage.cost === 'number' ? usage.cost : null,
      },
    });
  });
}

function grew(before: Usage, after: Usage): boolean {
  if (after.usage !== 'reported' || typeof after.tokens !== 'number') return false;
  return before.tokens === 'unknown' || after.tokens > before.tokens;
}

export function rereadLater(d: LateDeps, t: LateTrace, posted: Usage): Op<void, StateError> {
  return op<{ errors: StateError }>('finish-usage-reread')(async (ctx) => {
    if (d.stopping()) return;
    await d.clock.sleep(TELEMETRY_STALE_MS, { signal: ctx.signal });
    if (d.stopping()) return;
    const usage = await ctx.use(t.read());
    const changed = grew(posted, usage);
    d.log.event({
      slot: t.slot,
      runId: t.runId,
      event: 'trace-usage-reread',
      detail: { runId: t.runId, grew: changed },
    });
    if (changed) await ctx.use(filled(d, t, usage));
  });
}

function missing(d: LateDeps, t: LateTrace, reason: string): void {
  d.log.event({
    slot: t.slot,
    runId: t.runId,
    event: 'trace-usage-missing',
    detail: { runId: t.runId, usage: reason },
  });
}

export function fillUsageLater(d: LateDeps, t: LateTrace): Op<void, StateError> {
  return op<{ errors: StateError }>('finish-usage-later')(async (ctx) => {
    const limit = t.endedAt + TELEMETRY_STALE_MS;
    let reason = 'no-telemetry';
    while (!d.stopping() && d.clock.now() < limit) {
      await d.clock.sleep(USAGE_RETRY_MS, { signal: ctx.signal });
      if (d.stopping()) break;
      const usage = await ctx.use(t.read());
      if (usage.usage === 'reported') {
        await ctx.use(filled(d, t, usage));
        d.later(`usage-reread:${t.runId}`, rereadLater(d, t, usage));
        return undefined;
      }
      reason = usage.usage;
    }
    missing(d, t, reason);
    return undefined;
  });
}

export interface PostedTrace extends LateTrace {
  readonly usage: Usage;
}

export function afterPosted(d: LateDeps, t: PostedTrace): Op<void> {
  return op('finish-after-posted')(async () => {
    if (t.usage.usage !== 'reported' && t.usage.usage !== 'no-session') {
      d.usageUnknown.add(t.runId);
    }
    if (t.usage.usage === 'reported') {
      d.later(`usage-reread:${t.runId}`, rereadLater(d, t, t.usage));
      return Promise.resolve();
    }
    if (!waitsForUsage(t.usage)) return;
    d.log.event({
      slot: t.slot,
      runId: t.runId,
      event: 'trace-usage-pending',
      detail: { runId: t.runId, usage: t.usage.usage },
    });
    d.later(`usage:${t.runId}`, fillUsageLater(d, t));
    return Promise.resolve();
  });
}
