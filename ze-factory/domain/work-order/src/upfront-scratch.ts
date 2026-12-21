import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, WorkState } from '@better-effect/zf-model';
import { writeInputs } from './inputs.ts';
import { input } from './request-kinds.ts';
import { scratchOf } from './scratch-request.ts';
import type { ScratchContext, ScratchTarget } from './scratch-request.ts';
import type { Measured } from './plan-measures.ts';
import { SCRATCH_END_TEXT } from './work-order-text.ts';

export const UPFRONT_STATES: readonly WorkState[] = Object.freeze(['red-review']);
export const UPFRONT_BASE = 'issue-branch';
export const UPFRONT_INDEX = 'scratch-worktree.md';

function upfrontText(path: string): string {
  return `Your scratch worktree is \`${path}\`, detached at \`${UPFRONT_BASE}\`, installed and built. The agent-director made it before your order. ${SCRATCH_END_TEXT} A request \`scratch-worktree\` with the base \`${UPFRONT_BASE}\` answers with this folder again while it holds no change.\n`;
}

export function upfrontInputs(
  context: ScratchContext,
  target: ScratchTarget,
): Op<Measured, StateError> {
  return op<{ errors: StateError }>('upfront-scratch')(async (ctx) => {
    const scratch = await ctx.use(scratchOf(context, target, UPFRONT_BASE));
    if (scratch.stopped) return { kind: 'stopped' };
    if (scratch.info === undefined) return { kind: 'measured', refs: [] };
    const file = input(
      UPFRONT_INDEX,
      `Your scratch worktree of the issue branch: \`${scratch.info.path}\`, made before your order.`,
      upfrontText(scratch.info.path),
    );
    const refs = await ctx.use(writeInputs(context.files, target.runDir, [file]));
    return { kind: 'measured', refs };
  });
}
