import type { LoopContext, LoopSwap, WiringContext } from './loop-context.ts';
import type { LoopDeps } from './loop-context.ts';
import type { Steps } from './steps.ts';

type Fixed = Pick<LoopContext, 'deps' | 'core' | 'tracker' | 'share' | 'git' | 'cell'>;

interface Live extends Pick<LoopContext, 'plan' | 'knowledge'> {
  readonly steps: Steps;
}

function swapped(deps: LoopDeps, wiring: WiringContext, was: Live, next: LoopSwap): Live {
  const plan = {
    ...was.plan,
    ...(next.config === undefined ? {} : { config: next.config }),
    ...(next.answer === undefined ? {} : { answer: next.answer }),
    ...(next.jobs === undefined ? {} : { jobs: next.jobs }),
  };
  const knowledge = next.knowledge ?? was.knowledge;
  const made = deps.steps({ ...wiring, plan, knowledge });
  const { sessionChecks } = was.steps;
  return {
    plan,
    knowledge,
    steps: sessionChecks === undefined ? made : { ...made, sessionChecks },
  };
}

export function liveContext(fixed: Fixed, wiring: WiringContext): LoopContext {
  const { deps } = fixed;
  let live: Live = {
    plan: wiring.plan,
    knowledge: wiring.knowledge,
    steps: deps.steps(wiring),
  };
  return {
    ...fixed,
    heavy: wiring.heavy,
    get plan() {
      return live.plan;
    },
    get knowledge() {
      return live.knowledge;
    },
    get steps() {
      return live.steps;
    },
    swap: (next) => {
      live = swapped(deps, wiring, live, next);
    },
  };
}
