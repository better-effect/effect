import type { Op } from '@better-effect/kernel';
import type { ContributeEnd } from './cli.ts';
import { runDryRun, runDirector } from '@better-effect/zf-director';
import type { StateError } from '@better-effect/zf-model';
import type { DirectorEnd, LoopDeps } from '@better-effect/zf-director';

export type GoEnd = Extract<ContributeEnd, { readonly kind: 'go' }>;

export function runPlan(end: GoEnd, deps: LoopDeps): Op<DirectorEnd, StateError> {
  return end.plan.flags.dryRun ? runDryRun(end.plan, deps) : runDirector(end.plan, deps);
}
