import { ciRequests } from '@better-effect/zf-gates';
import type { RequestExecutor } from '@better-effect/zf-ports';
import type { RequestContext } from '@better-effect/zf-work-order';
import { keptFor } from './kept.ts';
import type { WiringContext } from './loop-context.ts';

const executorFor = Object.freeze(
  keptFor((): { made: RequestExecutor | undefined } => ({ made: undefined })),
);

export function requestExecutorOf(
  c: Pick<WiringContext, 'deps' | 'git' | 'memory' | 'plan' | 'tracker'>,
): Pick<RequestContext, 'requestExecutor'> {
  const config = c.plan.config.requestExecutor;
  const { ciRuns, ciTexts } = c.tracker;
  if (config?.kind !== 'ci' || ciRuns === undefined || ciTexts === undefined) return {};
  const held = executorFor(c.memory);
  held.made ??= ciRequests({
    ci: ciRuns,
    texts: ciTexts,
    git: c.git,
    mainClone: c.plan.mainClone,
    deleteRef: (ref) => c.tracker.deleteRef(ref),
    repository: c.plan.repository,
    config,
    note: ({ event, detail }) => {
      c.deps.log.event({ event, detail });
    },
  });
  return { requestExecutor: held.made };
}
