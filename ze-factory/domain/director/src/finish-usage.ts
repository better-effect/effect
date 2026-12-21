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

export type LateDeps = Pick<FinishDeps, 'clock' | 'log' | 'tracker' | 'usageUnknown' | 'stopping'>;

export interface LateTrace {
  readonly slot: string;
  readonly runId: string;
  readonly commentId: number;
  readonly endedAt: number;
  readonly read: () => Op<Usage>;
  readonly rebuild: (usage: Usage) => string;
}

export function usageOfEnding(
  d: FinishDeps,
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
      const usage = await ctx.use(t.read());
      if (usage.usage === 'reported') return ctx.use(filled(d, t, usage));
      reason = usage.usage;
    }
    if (d.stopping()) {
      const usage = await ctx.use(t.read());
      if (usage.usage === 'reported') return ctx.use(filled(d, t, usage));
      reason = usage.usage;
    }
    missing(d, t, reason);
    return undefined;
  });
}
