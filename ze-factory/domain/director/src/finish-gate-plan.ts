import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultFile, StateError, WorkOrder } from '@better-effect/zf-model';
import { planBaseGate } from '@better-effect/zf-gates';
import type { GateDeps, GateStep } from '@better-effect/zf-gates';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

export const PLAN_BODY_LIMIT = 65_536;
export const SAVED_BODY = 'inputs/issue.md';
const HANDOFF_ROW = 'plan-handoff';

export interface PlanGate {
  readonly bodyName: string | undefined;
}

export function planGateWanted(
  order: Pick<WorkOrder, 'state'>,
  result: Pick<ResultFile, 'effects'>,
  effectsDone: number,
): PlanGate | undefined {
  if (order.state !== 'plan') return undefined;
  const at = result.effects.findIndex(
    (effect) => effect.kind === 'swap-state-label' && effect.row === HANDOFF_ROW,
  );
  if (at === -1 || at < effectsDone) return undefined;
  const edits = result.effects.filter((effect) => effect.kind === 'edit-issue-body');
  const last = edits.at(-1);
  return { bodyName: last?.kind === 'edit-issue-body' ? last.bodyFile : undefined };
}

function followUp(what: string): GateStep {
  return { kind: 'follow-up', gate: 'plan-base', findings: [{ what, logs: [], exit: undefined }] };
}

function unreadable(
  name: string,
  why: 'missing' | 'link' | 'not-regular' | 'too-large' | 'outside',
) {
  return why === 'missing'
    ? followUp(`The body file ${name} is missing in the run folder.`)
    : followUp(
        `The body file ${name} is not a regular file in the run folder of at most ${String(PLAN_BODY_LIMIT)} bytes.`,
      );
}

export function planBaseStep(
  a: ActInput,
  held: Held,
  deps: GateDeps,
  wanted: PlanGate,
): Op<GateStep, StateError> {
  return op<{ errors: StateError }>('finish-plan-base')(async (ctx) => {
    const { runDir } = held.run;
    const name = wanted.bodyName ?? SAVED_BODY;
    const read = await ctx.use(a.d.files.readSafe(runDir, name, PLAN_BODY_LIMIT));
    if (read.kind === 'missing') return unreadable(name, 'missing');
    if (read.kind === 'refused') return unreadable(name, read.why);
    const round = held.run.gateRounds + 1;
    const copy = `plan-base-${String(round)}.md`;
    await ctx.use(a.d.files.write(`${runDir}/logs`, copy, read.text));
    return ctx.use(
      planBaseGate(
        deps,
        { runDir, round, mainClone: a.d.mainClone, commands: a.d.commands },
        `${runDir}/logs/${copy}`,
      ),
    );
  });
}
