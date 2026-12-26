import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { askedOnce, planBaseOf, planRedFormGate } from '@better-effect/zf-gates';
import type { GateDeps, GateStep } from '@better-effect/zf-gates';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import { sentPatchesOf } from '@better-effect/zf-work-order';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

const MAIN = 'origin/main';
const MARK = 'plan-red-form';
const MESSAGE = 'test: the RED form of the plan';
const ADDED_STUB: Readonly<RegExp> = Object.freeze(/^\+(?!\+\+ ).*\bnotImplemented\b/mu);

export function redPartOf(patches: readonly string[]): string | undefined {
  return patches.findLast((patch) => ADDED_STUB.test(patch));
}

export function planRedForm(
  a: ActInput,
  held: Held,
  deps: GateDeps,
  plan: string,
): Op<GateStep, StateError> {
  return op<{ errors: StateError }>('finish-plan-red-form')(async (ctx) => {
    const { git, files, mainClone, commands } = a.d;
    const { runDir, gateRounds } = held.run;
    if ((commands.planRunOnRecord ?? 'off') === 'off') return { kind: 'ok' };
    const patch = redPartOf(await ctx.use(sentPatchesOf(runFilesOf(files), runDir)));
    if (patch === undefined) return { kind: 'ok' };
    const ask = { ours: planBaseOf(plan) ?? MAIN, patch, message: MESSAGE };
    const made = await ctx.use(attempt(git.treeCommit(ask)));
    if (made.kind === 'failed' || made.value.kind !== 'made') return { kind: 'ok' };
    const input = { runDir, round: gateRounds + 1, mainClone, commands };
    const step = await ctx.use(planRedFormGate(deps, input, made.value.sha));
    return ctx.use(askedOnce(deps, { runDir, name: MARK }, step));
  });
}
