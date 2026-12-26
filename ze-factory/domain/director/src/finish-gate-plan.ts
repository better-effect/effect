import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultFile, StateError, WorkOrder } from '@better-effect/zf-model';
import { closedFoldersInPlan, planBaseGate } from '@better-effect/zf-gates';
import type { GateDeps, GateStep } from '@better-effect/zf-gates';
import type { Held } from './finish-common.ts';
import { planProofPublished } from './finish-gate-proof.ts';
import type { ActInput } from './finish-stage.ts';
import { planRedForm } from './plan-red-form.ts';
import { planTestsCheck } from './plan-tests-check.ts';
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

function unreadable(
  name: string,
  limit: number,
  why: 'missing' | 'link' | 'not-regular' | 'too-large' | 'outside',
) {
  return why === 'missing'
    ? followUp(`The body file ${name} is missing in the run folder.`)
    : followUp(
        `The body file ${name} is not a regular file in the run folder of at most ${String(limit)} bytes.`,
      );
}

function bothOf(base: GateStep, closed: GateStep): GateStep {
  if (base.kind === 'ok' && closed.kind === 'ok') {
    const notes = [...(base.notes ?? []), ...(closed.notes ?? [])];
    return notes.length === 0 ? { kind: 'ok' } : { kind: 'ok', notes };
  }
  if (closed.kind !== 'follow-up') return base.kind === 'follow-up' ? base : closed;
  if (base.kind !== 'follow-up') return closed;
  return { ...base, findings: [...base.findings, ...closed.findings] };
}

const LABELS_LINE: Readonly<RegExp> = Object.freeze(/^State: \S+ Labels: (.*)\.$/u);
const HEADER_LINES = 4;

export function savedLabelsOf(issue: string): readonly string[] {
  for (const line of issue.split(/\r?\n/u, HEADER_LINES)) {
    const labels = LABELS_LINE.exec(line)?.[1];
    if (labels !== undefined) return labels.split(', ');
  }
  return [];
}

function savedLabels(a: ActInput, held: Held): Op<readonly string[], StateError> {
  return op<{ errors: StateError }>('finish-plan-labels')(async (ctx) => {
    const saved = await ctx.use(a.d.files.readSafe(held.run.runDir, SAVED_BODY, SAVED_BODY_LIMIT));
    return saved.kind === 'text' ? savedLabelsOf(saved.text) : [];
  });
}

function planBaseStep(
  a: ActInput,
  held: Held,
  deps: GateDeps,
  wanted: PlanGate,
): Op<GateStep, StateError> {
  return op<{ errors: StateError }>('finish-plan-base')(async (ctx) => {
    const { runDir } = held.run;
    const name = wanted.bodyName ?? SAVED_BODY;
    const limit = wanted.bodyName === undefined ? SAVED_BODY_LIMIT : PLAN_BODY_LIMIT;
    const read = await ctx.use(a.d.files.readSafe(runDir, name, limit));
    if (read.kind === 'missing') return unreadable(name, limit, 'missing');
    if (read.kind === 'refused') return unreadable(name, limit, read.why);
    const round = held.run.gateRounds + 1;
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
      closedFoldersInPlan({
        git: deps.git,
        file: a.d.commands.closedFolders,
        text: read.text,
        labels: await ctx.use(savedLabels(a, held)),
      }),
    );
    return bothOf(base, closed);
  });
}

export function planHandoffStep(
  a: ActInput,
  held: Held,
  deps: GateDeps,
  wanted: PlanGate,
): Op<GateStep, StateError> {
  return op<{ errors: StateError }>('finish-plan-handoff')(async (ctx) => {
    const base = await ctx.use(planBaseStep(a, held, deps, wanted));
    const { publishPlanProof, planRunOnRecord = 'off' } = a.d.commands;
    if (base.kind !== 'ok' || (publishPlanProof !== true && planRunOnRecord === 'off')) return base;
    const { runDir, gateRounds } = held.run;
    const copy = planCopyOf(gateRounds + 1);
    const read = await ctx.use(a.d.files.readSafe(`${runDir}/logs`, copy, SAVED_BODY_LIMIT));
    if (read.kind !== 'text') return base;
    const plan = read.text;
    const form = await ctx.use(planRedForm(a, held, deps, plan));
    const checked = bothOf(form, await ctx.use(planTestsCheck(a, held, plan)));
    if (checked.kind !== 'ok') return checked;
    if (publishPlanProof === true) await ctx.use(planProofPublished(a, held, plan));
    return bothOf(base, checked);
  });
}
