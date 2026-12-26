import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultFile, StateError, WorkOrder } from '@better-effect/zf-model';
import { closedFoldersInPlan, planBaseGate } from '@better-effect/zf-gates';
import type { GateDeps, GateStep } from '@better-effect/zf-gates';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { planCopyOf } from './progress.ts';

export const PLAN_BODY_LIMIT = 65_536;
export const SAVED_BODY = 'inputs/issue.md';
const BYTES_PER_CHARACTER = 4;
const SAVED_HEADER_ROOM = 4096;
export const SAVED_BODY_LIMIT = PLAN_BODY_LIMIT * BYTES_PER_CHARACTER + SAVED_HEADER_ROOM;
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

type Unread = 'missing' | 'link' | 'not-regular' | 'too-large' | 'outside';

export function unreadableText(name: string, why: Unread, limit = PLAN_BODY_LIMIT): string {
  return why === 'missing'
    ? `The body file ${name} is missing in the run folder.`
    : `The body file ${name} is not a regular file in the run folder of at most ${String(limit)} bytes.`;
}

function bothOf(base: GateStep, closed: GateStep): GateStep {
  if (closed.kind !== 'follow-up') return base.kind === 'follow-up' ? base : closed;
  if (base.kind !== 'follow-up') return closed;
  return { ...base, findings: [...base.findings, ...closed.findings] };
}

export function planBaseStep(
  a: ActInput,
  held: Held,
  deps: GateDeps,
  wanted: PlanGate,
  round = held.run.gateRounds + 1,
): Op<GateStep, StateError> {
  return op<{ errors: StateError }>('finish-plan-base')(async (ctx) => {
    const { runDir } = held.run;
    const name = wanted.bodyName ?? SAVED_BODY;
    const limit = wanted.bodyName === undefined ? SAVED_BODY_LIMIT : PLAN_BODY_LIMIT;
    const read = await ctx.use(a.d.files.readSafe(runDir, name, limit));
    if (read.kind === 'missing') return followUp(unreadableText(name, 'missing', limit));
    if (read.kind === 'refused') return followUp(unreadableText(name, read.why, limit));
    const copy = planCopyOf(round);
    await ctx.use(a.d.files.write(`${runDir}/logs`, copy, read.text));
    const base = await ctx.use(
      planBaseGate(
        deps,
        { runDir, round, mainClone: a.d.mainClone, commands: a.d.commands },
        `${runDir}/logs/${copy}`,
      ),
    );
    if (base.kind === 'failed') return base;
    const closed = await ctx.use(
      closedFoldersInPlan({ git: deps.git, file: a.d.commands.closedFolders, text: read.text }),
    );
    return bothOf(base, closed);
  });
}
