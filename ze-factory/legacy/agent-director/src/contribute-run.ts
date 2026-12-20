import type { Op } from '@better-effect/kernel';
import type { ContributeEnd } from './cli.ts';
import { runDryRun } from './dry-run.ts';
import type { StateError } from './errors.ts';
import { runDirector } from './loop.ts';
import type { DirectorEnd, LoopDeps } from './loop-context.ts';

export type GoEnd = Extract<ContributeEnd, { readonly kind: 'go' }>;

export function runPlan(end: GoEnd, deps: LoopDeps): Op<DirectorEnd, StateError> {
  return end.plan.flags.dryRun ? runDryRun(end.plan, deps) : runDirector(end.plan, deps);
}
