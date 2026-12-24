import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, WorkState } from '@better-effect/zf-model';
import type { Marker } from '@better-effect/zf-process-rules';
import { gateLogInputs } from './gate-log-inputs.ts';
import { writeInputs } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import type { Measured } from './plan-measures.ts';
import { specReports } from './spec-reports.ts';
import type { ScratchContext, ScratchTarget } from './scratch-request.ts';
import { upfrontInputs } from './upfront-scratch.ts';

export const SPEC_REPORT_STATES: readonly WorkState[] = Object.freeze(['red-review']);
export const GATE_LOG_STATES: readonly WorkState[] = Object.freeze(['code-review', 'green']);
export const REPORT_STATES: readonly WorkState[] = Object.freeze([
  ...SPEC_REPORT_STATES,
  ...GATE_LOG_STATES,
]);
const FILES_CHANGED = 'files-changed.txt';

export interface ReportFacts {
  readonly tree: string | undefined;
  readonly list: readonly InputFile[];
  readonly markers: readonly Marker[];
}

function upfrontOf(context: ScratchContext, target: ScratchTarget): Op<Measured, StateError> {
  if (context.orderSpeed?.upfrontScratch !== false) return upfrontInputs(context, target);
  return op<{ errors: StateError }>('upfront-skipped')(async () =>
    Promise.resolve<Measured>({ kind: 'measured', refs: [] }),
  );
}

export function reportedInputs(
  context: ScratchContext,
  target: ScratchTarget,
  facts: ReportFacts,
): Op<Measured, StateError> {
  return op<{ errors: StateError }>('reported-inputs')(async (ctx) => {
    if (GATE_LOG_STATES.includes(target.state)) {
      const copies = await ctx.use(
        gateLogInputs(
          { files: context.files, runDir: target.runDir, runId: target.runId },
          facts.markers,
        ),
      );
      const refs = await ctx.use(writeInputs(context.files, target.runDir, copies));
      return { kind: 'measured', refs };
    }
    const upfront = await ctx.use(upfrontOf(context, target));
    if (upfront.kind === 'stopped') return upfront;
    const changedText = facts.list.find((item) => item.name === FILES_CHANGED)?.text ?? '';
    const reports = await ctx.use(
      specReports(context, target, { tree: facts.tree, changedText, markers: facts.markers }),
    );
    if (reports.kind === 'stopped') return { kind: 'stopped' };
    const refs = await ctx.use(writeInputs(context.files, target.runDir, reports.files));
    return { kind: 'measured', refs: [...upfront.refs, ...refs] };
  });
}
