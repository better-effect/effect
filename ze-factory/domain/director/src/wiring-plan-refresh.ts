import type { Claimed } from '@better-effect/zf-claims';
import { op } from '@better-effect/kernel';
import { ownershipGate } from '@better-effect/zf-effects';
import type { Gate } from '@better-effect/zf-effects';
import { sourceBaseCheckWords } from '@better-effect/zf-work-order';
import type { PrepareContext } from '@better-effect/zf-work-order';
import { prepareEnv } from '@better-effect/zf-worktrees';
import type { WiringContext } from './loop-context.ts';
import { planRefreshOf } from './plan-refresh.ts';
import { recordOf } from './wiring-deps.ts';
import { tuningOf } from './wiring-tuning.ts';

const CHECK_LIMIT_MS = 120_000;

function ownerOf(c: WiringContext, slot: string) {
  return op('plan-refresh-owner')(async (ctx): Promise<Gate> => {
    const held = recordOf(c, slot)?.run;
    if (held === null || held === undefined) return { kind: 'lost', holderState: undefined };
    const deps = {
      git: c.git,
      tracker: c.tracker,
      clock: c.deps.clock,
      budgets: c.knowledge.limits.retry,
      wait: tuningOf(c).waitOf,
      standing: () => c.memory.beats.get(slot)?.standing?.(),
    };
    return ctx.use(ownershipGate(deps, held));
  });
}

export function withPlanRefresh(
  c: WiringContext,
  context: PrepareContext,
  claimed: Claimed,
): PrepareContext {
  const { config, mainClone } = c.plan;
  if (config.planReview?.movedBase !== 'runner' || claimed.state !== 'plan-review') return context;
  return {
    ...context,
    refreshPlan: planRefreshOf({
      files: context.files,
      git: context.git,
      tracker: context.tracker,
      log: c.deps.log,
      baseReturns: config.planReview.baseReturns,
      aborted: () => context.signal.aborted,
      check: (file, more) => {
        const [command = 'node', ...args] = sourceBaseCheckWords({
          command: config.planBase,
          mainClone,
          cwd: mainClone,
          file,
        });
        return context.exec({
          command,
          args: [...args, ...more],
          cwd: mainClone,
          env: prepareEnv(mainClone, context.nxCacheFolder),
          timeout: CHECK_LIMIT_MS,
          abort: context.signal,
        });
      },
      owner: () => ownerOf(c, claimed.slot),
    }),
  };
}
