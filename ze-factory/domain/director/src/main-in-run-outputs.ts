import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { heldOf } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { committedOutputs } from './finish-gate-reports.ts';
import type { ActInput } from './finish-stage.ts';
import { stuckStep } from './generate-failures.ts';
import { gitPathsOf } from './generate-main-text.ts';
import { stop, stoppedByPerson } from './proposal-common.ts';
import { regenerated } from './proposal-generate.ts';

export const MERGED_MESSAGE = 'chore: write the generated files again after the merge of main';
const BRANCH_RANGE = 'origin/main...HEAD';

export type MergedOutputs =
  | { readonly kind: 'done'; readonly head: string; readonly lines: readonly string[] }
  | { readonly kind: 'broken'; readonly head: string; readonly lines: readonly string[] }
  | { readonly kind: 'ended'; readonly step: Step };

function movedStep(a: ActInput, path: string, head: string): Op<Step | undefined> {
  return op('merged-outputs-head')(async (inner) => {
    const at = await inner.use(attempt(a.d.git.head(path)));
    if (at.kind !== 'ok') return stop('director-commit-failed');
    return at.value === head ? undefined : stop('worktree-changed-outside-director');
  });
}

function committed(
  a: ActInput,
  held: Held,
  input: {
    readonly path: string;
    readonly head: string;
    readonly written: readonly string[];
    readonly notes: readonly string[];
  },
): Op<MergedOutputs, StateError> {
  return op<{ errors: StateError }>('merged-outputs-committed')(async (ctx) => {
    const { path, head, written, notes } = input;
    const made = await ctx.use(
      committedOutputs(a, held, { path, expected: head, message: MERGED_MESSAGE, written, notes }),
    );
    if (made.kind === 'ended') return made;
    const now = heldOf(a.d, held.slot.slot)?.run.proposal?.head;
    return { kind: 'done', head: now ?? head, lines: made.notes };
  });
}

function brokenOrStopped(
  a: ActInput,
  held: Held,
  input: { readonly head: string; readonly lines: readonly string[] },
): MergedOutputs {
  if (a.d.stopped(held.slot.slot)) return { kind: 'ended', step: stoppedByPerson() };
  return { kind: 'broken', ...input };
}

export function mergedOutputs(
  a: ActInput,
  held: Held,
  input: { readonly path: string; readonly head: string; readonly fresh?: boolean },
): Op<MergedOutputs, StateError> {
  return op<{ errors: StateError }>('merged-outputs')(async (ctx) => {
    const { path, head, fresh = false } = input;
    const found = await ctx.use(attempt(a.d.git.diff(path, BRANCH_RANGE, true)));
    if (found.kind !== 'ok') return { kind: 'ended', step: stop('director-commit-failed') };
    const files = gitPathsOf(found.value);
    const made = await ctx.use(regenerated(a, held, { path, files, batch: true, fresh }));
    const moved = await ctx.use(movedStep(a, path, head));
    if (moved !== undefined) return { kind: 'ended', step: moved };
    switch (made.kind) {
      case 'stuck':
        return { kind: 'ended', step: stuckStep(made.cause) };
      case 'failed':
        return { kind: 'ended', step: stop('director-commit-failed') };
      case 'broken':
        return brokenOrStopped(a, held, { head, lines: made.notes });
      case 'done':
        return made.written.length === 0
          ? { kind: 'done', head, lines: made.notes }
          : ctx.use(committed(a, held, { path, head, written: made.written, notes: made.notes }));
      default:
        return made satisfies never;
    }
  });
}
