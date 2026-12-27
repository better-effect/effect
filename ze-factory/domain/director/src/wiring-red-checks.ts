import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Claimed } from '@better-effect/zf-claims';
import type { StateError } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import type { PrepareContext, Prepared } from '@better-effect/zf-work-order';
import type { WiringContext } from './loop-context.ts';
import { mainRedOf } from './red-check-main.ts';
import { withRedChecks } from './red-checks.ts';
import { orderWithKit } from './wiring-ready.ts';

export function orderWithRedChecks(
  c: WiringContext,
  context: PrepareContext,
  claimed: Claimed,
): Op<Prepared, StateError> {
  const ordered = orderWithKit(c, context, claimed);
  if (c.plan.config.codeReview?.redChecks !== 'runner') return ordered;
  const { repository, config } = c.plan;
  const { ghRead } = c.tracker;
  const mainRed = mainRedOf({ ghRead, repository, branch: 'main' });
  const ports = {
    files: runFilesOf(c.deps.files.runs),
    log: c.deps.log,
    ...(config.claimChecks?.mainRed === true ? { mainRed } : {}),
  };
  return op<{ errors: StateError }>('order-with-red-checks')(async (ctx) =>
    ctx.use(withRedChecks(ports, await ctx.use(ordered))),
  );
}
