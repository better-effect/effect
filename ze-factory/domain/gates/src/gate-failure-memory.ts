import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { baseOf } from './gate-cache.ts';
import { OUTSIDE_EXIT, findingOf } from './gate-findings.ts';
import { gatesOf } from './gate-parse.ts';
import { sameKey } from './gate-pass.ts';
import type { PassKey } from './gate-pass.ts';
import type { Gate } from './gate-run.ts';
import type { GateResult } from './gate-types.ts';

type FollowUpStep = Extract<GateResult, { readonly kind: 'follow-up' }>;

export function repeatedFailure(g: Gate, head: string): Op<FollowUpStep | undefined> {
  return op('gate-failure-repeated')(async (ctx) => {
    const stored = await ctx.use(g.d.passes.lastFailure(g.i.runID));
    if (stored === undefined) return undefined;
    const base = await ctx.use(baseOf(g));
    const same =
      stored.head === head &&
      base === stored.base &&
      stored.expectedRedFailures === g.i.expectedRedFailures;
    const gate = gatesOf(g.i.state).find((name) => name === stored.gate);
    if (!same || gate === undefined) return undefined;
    g.d.log.event({
      slot: g.i.slot,
      event: 'gate-failure-repeated',
      detail: { issue: g.i.issue, gate: stored.gate, head },
    });
    const what = `The same result after a failed gate: change the tree, or end blocked. No new commit since this gate failed at ${stored.at}, so no gate ran again.`;
    return { kind: 'follow-up', gate, findings: [findingOf(what), ...stored.findings] };
  });
}

export function rememberFailure(
  g: Gate,
  head: string,
  step: FollowUpStep,
  key?: PassKey,
): Op<void> {
  return op('gate-failure-remember')(async (ctx) => {
    const outside = step.findings.every((found) => found.exit === OUTSIDE_EXIT);
    const base = outside ? undefined : await ctx.use(baseOf(g));
    if (base === undefined) return;
    const last = await ctx.use(g.d.passes.lastFailure(g.i.runID));
    const again = key?.content !== undefined && last?.key !== undefined && sameKey(last.key, key);
    await ctx.use(
      g.d.passes.saveFailure({
        runID: g.i.runID,
        head,
        base,
        expectedRedFailures: g.i.expectedRedFailures,
        gate: step.gate,
        findings: step.findings,
        at: new Date(g.d.now()).toISOString(),
        ...(key === undefined ? {} : { key }),
        ...(again ? { confirmed: true } : {}),
        ...(step.tasks === undefined ? {} : { tasks: step.tasks }),
      }),
    );
  });
}
