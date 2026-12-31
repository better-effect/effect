import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GateResult } from '@better-effect/zf-gates';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Held, Step } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { stop } from './proposal-common.ts';
import { digestOfEdit } from './proposal-edit.ts';
import { stuckStep } from './generate-failures.ts';
import { regenerated } from './proposal-generate.ts';
import { commitChecked } from './proposal-index.ts';

export const REPORTS_MESSAGE = 'chore: write the API reports again';
export const REPORTS_WRITTEN_NOTE = 'The director wrote these files again and committed them:';

export type Reports =
  | { readonly kind: 'kept'; readonly notes: readonly string[] }
  | { readonly kind: 'committed'; readonly notes: readonly string[] }
  | { readonly kind: 'ended'; readonly step: Step };

const KEPT: Reports = Object.freeze({ kind: 'kept', notes: Object.freeze([]) });

function canRepair(a: ActInput, held: Held): boolean {
  return Boolean(a.order.workflow) && held.run.effectsDone === 0;
}

export function committedOutputs(
  a: ActInput,
  held: Held,
  input: {
    readonly path: string;
    readonly expected: string | undefined;
    readonly message: string;
    readonly written: readonly string[];
    readonly notes: readonly string[];
  },
): Op<Reports, StateError> {
  return op<{ errors: StateError }>('reports-committed')(async (ctx) => {
    const { path, expected, message, written, notes } = input;
    const { proposal } = held.run;
    const head = await ctx.use(attempt(a.d.git.head(path)));
    if (head.kind !== 'ok') return { kind: 'ended', step: stop('director-commit-failed') };
    if (expected !== undefined && expected !== head.value) {
      return { kind: 'ended', step: stop('worktree-changed-outside-director') };
    }
    const outputs = written.map((file) => ({ path: file, regular: true }));
    const step = await ctx.use(
      commitChecked(a, held, {
        path,
        head: head.value,
        change: { base: proposal?.base ?? head.value, message },
        digestOf: (after) => proposal?.digest ?? digestOfEdit(outputs, after),
        allowed: written,
        notes,
      }),
    );
    if (step.kind !== 'go') return { kind: 'ended', step };
    return {
      kind: 'committed',
      notes: [...notes, `${REPORTS_WRITTEN_NOTE} ${written.join(', ')}.`],
    };
  });
}

function proposalHead(held: Held): string | undefined {
  return held.run.proposal?.head;
}

export function reportsWritten(
  a: ActInput,
  held: Held,
  outcome: GateResult,
): Op<Reports, StateError> {
  return op<{ errors: StateError }>('reports-written')(async (ctx) => {
    const path = held.run.worktree?.path;
    if (outcome.kind !== 'follow-up' || path === undefined) return KEPT;
    if (!canRepair(a, held)) return KEPT;
    const failedTasks = outcome.tasks ?? [];
    const made = await ctx.use(regenerated(a, held, { path, files: [], failedTasks }));
    if (made.kind === 'stuck') return { kind: 'ended', step: stuckStep(made.cause) };
    if (made.kind === 'broken') return { kind: 'kept', notes: made.notes };
    if (made.kind !== 'done') return { kind: 'ended', step: stop('director-commit-failed') };
    const { written, notes } = made;
    if (written.length === 0) return { kind: 'kept', notes };
    const expected = proposalHead(held);
    const input = { path, expected, message: REPORTS_MESSAGE, written, notes };
    return ctx.use(committedOutputs(a, held, input));
  });
}
