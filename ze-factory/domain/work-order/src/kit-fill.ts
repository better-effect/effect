import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { markersOf } from '@better-effect/zf-process-rules';
import type { RequestContext } from './request-kinds.ts';
import { fillInputs } from './inputs-collect.ts';
import { INPUTS_FOLDER, issueText } from './inputs.ts';
import { ISSUE_FILE, MEASURE_STATES } from './measure-kit.ts';
import type { OrderKit } from './order-kit.ts';
import { snapshotOf } from './order-snapshot.ts';
import type { SnapshotAsk, SnapshotContext } from './order-snapshot.ts';
import { sourceBaseCheck } from './plan-measures.ts';
import { wantsPrepare } from './room-scratch.ts';
import { branchOf } from './work-order.ts';

export type FillContext = Omit<RequestContext, 'record' | 'kit' | 'takeRoom'> &
  SnapshotContext & { readonly repository: string };
export interface FillAsk extends SnapshotAsk {
  readonly runDir: string;
}
export type Filled =
  | { readonly kind: 'filled' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed'; readonly why: string };

function checkAhead(
  context: FillContext,
  input: { readonly ask: FillAsk; readonly kit: OrderKit; readonly text: string },
): Op<void, StateError> {
  const { ask, kit, text } = input;
  const issueFile = `${ask.runDir}/${INPUTS_FOLDER}/${String(ask.issue)}-${ISSUE_FILE}`;
  return op<{ errors: StateError }>('fill-base-check')(async (ctx) => {
    if (!MEASURE_STATES.includes(ask.state) || wantsPrepare(context, ask.state)) return;
    await ctx.use(context.files.writeText(issueFile, text));
    try {
      await ctx.use(
        sourceBaseCheck(
          { ...context, kit },
          { cwd: context.mainClone, issueFile, issueText: text, heavy: true },
        ),
      );
    } finally {
      await ctx.use(
        recover(context.files.remove(issueFile), { StateError: (): undefined => undefined }),
      );
    }
  });
}

function halted({ signal }: Pick<FillContext, 'signal'>): boolean {
  return signal.aborted;
}

export function fillKit(context: FillContext, ask: FillAsk, kit: OrderKit): Op<Filled, StateError> {
  return op<{ errors: StateError }>('fill-order-kit')(async (ctx) => {
    const read = await ctx.use(snapshotOf(context, ask));
    if (halted(context)) return { kind: 'stopped' };
    if (read.kind === 'unreadable') return { kind: 'failed', why: read.detail };
    const { snapshot, queue } = read;
    await ctx.use(
      fillInputs(context.tracker, context.git, {
        state: ask.state,
        snapshot,
        queue,
        markers: markersOf(context.markerTexts, snapshot),
        markerTexts: context.markerTexts,
        rows: context.rows,
        mainClone: context.mainClone,
        branch: branchOf(context, ask, snapshot),
        questionQueue: context.questionQueue,
        kit,
      }),
    );
    if (halted(context)) return { kind: 'stopped' };
    await ctx.use(checkAhead(context, { ask, kit, text: issueText(snapshot.issue) }));
    return halted(context) ? { kind: 'stopped' } : { kind: 'filled' };
  });
}
