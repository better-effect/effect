import type { Op } from '@better-effect/kernel';
import type { ContributeEnd } from './cli.ts';
import { runDryRun } from '@better-effect/zf-director/internal/dry-run.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { runDirector } from '@better-effect/zf-director/internal/loop.ts';
import type { DirectorEnd, LoopDeps } from '@better-effect/zf-director/internal/loop-context.ts';

export type GoEnd = Extract<ContributeEnd, { readonly kind: 'go' }>;

export function runPlan(end: GoEnd, deps: LoopDeps): Op<DirectorEnd, StateError> {
  return end.plan.flags.dryRun ? runDryRun(end.plan, deps) : runDirector(end.plan, deps);
}
