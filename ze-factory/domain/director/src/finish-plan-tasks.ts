import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  firstPlanTask,
  nextPlanTask,
  planTaskSpans,
  STOP_CAUSE,
  withGates,
} from '@better-effect/zf-model';
import type { GateFinding, PlanTask, PlanTaskRecord, StateError } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import {
  isNotNeeded,
  PLAN_TASK_BODY,
  planRepairLines,
  planTaskLines,
  withEmptySections,
} from '@better-effect/zf-work-order';
import type { TaskAsk } from '@better-effect/zf-work-order';
import { endingOf, patchRun, timed } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { gateDepsOf, newTally } from './finish-gate-deps.ts';
import { PLAN_BODY_LIMIT, planGateWanted, unreadableText } from './finish-gate-plan.ts';
import { failedEnding } from './finish-gate-stage.ts';
import { CONCLUSION_STEPS, TASK_STEPS } from './finish-plan-steps.ts';
import type { TaskInput, TaskStep, TaskVerdict } from './finish-plan-steps.ts';
import { GO } from './finish-stage.ts';
import type { ActInput, Stage } from './finish-stage.ts';

const GATE = 'plan-tasks';
const NO_BODY_EDIT = `The hand-off has no effect \`edit-issue-body\` with \`${PLAN_TASK_BODY}\`.`;
const FINDING_LINES = 30;
const MAX_FINDINGS = 20;

interface Open {
  readonly a: ActInput;
  readonly held: Held;
  readonly record: PlanTaskRecord;
  readonly limit: number;
}
type Refusal = Extract<TaskVerdict, { readonly kind: 'refused' }>;
interface Checked {
  readonly verdict: TaskVerdict;
  readonly body: string;
}

function findingText({ what, logs, exit }: GateFinding): string {
  const lines = what.split('\n');
  const cut = lines.length - FINDING_LINES;
  const shown =
    cut > 0 ? [...lines.slice(0, FINDING_LINES), `and ${String(cut)} more lines`] : lines;
  const names = logs.map((log) => `\`${log}\``).join(', ');
  return [
    ...shown,
    ...(exit === undefined ? [] : [exit]),
    ...(names === '' ? [] : [`Log: ${names}`]),
  ].join('\n  ');
}

function sent(open: Open, lines: readonly string[], record: PlanTaskRecord): Op<Step, StateError> {
  return op<{ errors: StateError }>('plan-task-sent')(async (ctx) => {
    const { d, r } = open.a;
    const { slot } = r;
    await ctx.use(patchRun(d, slot, (run) => ({ ...run, planTasks: record })));
    await ctx.use(patchSlot(d.state, slot, (each) => ({ ...each, phase: 'running' })));
    const effectsDone = open.held.run.effectsDone;
    const followUp = await ctx.use(
      d.followUp({ slot, kind: 'verified', lines, files: [], effectsDone }),
    );
    return { kind: 'out', value: { kind: 'follow-up', followUp } };
  });
}

function noted(open: Open, event: string, detail: Readonly<Record<string, unknown>>): void {
  const { d, r } = open.a;
  const { issue, runId } = open.held.run;
  const { task, repairs } = open.record;
  d.log.event({ slot: r.slot, runId, event, detail: { issue, task, repairs, ...detail } });
}

function refusedStep(open: Open, refused: Refusal, body: string): Op<Step, StateError> {
  return op<{ errors: StateError }>('plan-task-refused')(async (ctx) => {
    const { check, base, help } = refused;
    const { task, repairs } = open.record;
    const more = refused.findings.length - MAX_FINDINGS;
    const findings = [
      ...refused.findings.slice(0, MAX_FINDINGS).map((finding) => findingText(finding)),
      ...(more > 0 ? [`and ${String(more)} more findings: read the logs`] : []),
    ];
    noted(open, 'plan-task-refused', { check });
    if (repairs >= open.limit) {
      return {
        kind: 'ending',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: `gate-failed: ${GATE}: task ${task}, check ${check}`,
          reason: `The micro task ${task} failed its check ${check} after ${String(repairs)} repairs. ${findings.join(' ')}`,
          keepWorktree: true,
        }),
      };
    }
    const ask: TaskAsk = { task, written: withEmptySections(body).written };
    const repair = repairs + 1;
    const lines = [
      ...planRepairLines(ask, { check, findings, repair, limit: open.limit, help }),
      ...(check === 'order' ? ['', ...planTaskLines(ask)] : []),
    ];
    const record = { ...open.record, repairs: repair, ...(base === undefined ? {} : { base }) };
    return ctx.use(sent(open, lines, record));
  });
}

function passedStep(
  open: Open,
  passed: Extract<TaskVerdict, { readonly kind: 'pass' }>,
  body: string,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('plan-task-passed')(async (ctx) => {
    const { d, r } = open.a;
    const now = d.clock.now();
    const done = planTaskSpans(open.record, now);
    const next = nextPlanTask(open.record.task);
    noted(open, 'plan-task-done', { seconds: done.at(-1)?.seconds ?? 0 });
    if (next === undefined) {
      await ctx.use(
        patchRun(d, r.slot, (run) => ({ ...run, planTasks: { ...open.record, done } })),
      );
      return passed.notes === undefined ? GO : { ...GO, extra: passed.notes };
    }
    const at = new Date(now).toISOString();
    const lines = [
      `The checks of the micro task \`${open.record.task}\` passed.`,
      ...planTaskLines({ task: next, written: withEmptySections(body).written }),
    ];
    return ctx.use(sent(open, lines, { ...open.record, task: next, at, repairs: 0, done }));
  });
}

function stepsRun(input: TaskInput, steps: readonly TaskStep[]): Op<Checked, StateError> {
  return op<{ errors: StateError }>('plan-task-checks')(async (ctx) => {
    let { body } = input;
    const notes: string[] = [];
    for (const step of steps) {
      if (input.a.d.stopped(input.a.r.slot)) {
        return { verdict: { kind: 'ended', cause: STOP_CAUSE }, body };
      }
      const verdict = await ctx.use(step({ ...input, body }));
      if (verdict.kind !== 'pass') return { verdict, body };
      notes.push(...(verdict.notes ?? []));
      body = verdict.body ?? body;
    }
    return { verdict: { kind: 'pass', ...(notes.length === 0 ? {} : { notes }) }, body };
  });
}

function orderProblem(open: Open, handsOff: boolean): Refusal | undefined {
  const { task } = open.record;
  const named: PlanTask | undefined = open.a.result.task ?? (handsOff ? 'base' : undefined);
  if (named === task) return undefined;
  const what = `The open micro task is ${task}, and your result ends ${named ?? 'no task'}.`;
  return { kind: 'refused', check: 'order', findings: [{ what, logs: [], exit: undefined }] };
}

function checkedTask(open: Open, bodyName: string, body: string): Op<Checked, StateError> {
  return op<{ errors: StateError }>('plan-task-checked')(async (ctx) => {
    const { a, held, record } = open;
    const { d } = a;
    const runner = await ctx.use(d.gating.runner());
    const tally = newTally();
    const startedAt = d.clock.now();
    const concluded = a.result.task === undefined && isNotNeeded(body);
    const past = record.done.reduce((sum, span) => sum + span.repairs + 1, 0);
    const checked = await ctx.use(
      stepsRun(
        {
          a,
          held,
          deps: gateDepsOf(a, held, { runner, tally }),
          record,
          bodyName,
          body,
          round: past + record.repairs + 1,
        },
        concluded ? CONCLUSION_STEPS : TASK_STEPS[record.task],
      ),
    );
    const ms = d.clock.now() - startedAt - tally.waitedMs;
    const refused = checked.verdict.kind === 'refused' ? GATE : undefined;
    await ctx.use(patchRun(d, a.r.slot, (run) => timed(run, withGates(run.timing, ms, refused))));
    return checked;
  });
}

function judged(open: Open, checked: Checked): Op<Step, StateError> {
  const { verdict, body } = checked;
  switch (verdict.kind) {
    case 'pass':
      return passedStep(open, verdict, body);
    case 'refused':
      return refusedStep(open, verdict, body);
    case 'ended':
      return op('plan-task-ended')(async () => Promise.resolve(failedEnding(verdict.cause)));
    default:
      return verdict satisfies never;
  }
}

interface Ended {
  readonly bodyName: string | undefined;
  readonly handsOff: boolean;
}

function endedOf({ order, result, r }: ActInput, held: Held): Ended | undefined {
  if (order.planTasks === undefined || r.from !== 'result') return undefined;
  const { effectsDone } = held.run;
  const handoff = effectsDone === 0 ? planGateWanted(order, result, 0) : undefined;
  if (handoff !== undefined) return { bodyName: handoff.bodyName, handsOff: true };
  return result.task === undefined ? undefined : { bodyName: PLAN_TASK_BODY, handsOff: false };
}

interface ReadBody {
  readonly name: string;
  readonly text: string | undefined;
  readonly problem: string;
}

function bodyRead(a: ActInput, held: Held, ended: Ended): Op<ReadBody, StateError> {
  return op<{ errors: StateError }>('plan-task-body')(async (ctx) => {
    const name = ended.bodyName ?? PLAN_TASK_BODY;
    const read = await ctx.use(a.d.files.readSafe(held.run.runDir, name, PLAN_BODY_LIMIT));
    if (ended.bodyName === undefined) return { name, text: undefined, problem: NO_BODY_EDIT };
    if (read.kind === 'text') return { name, text: read.text, problem: '' };
    const why = read.kind === 'missing' ? 'missing' : read.why;
    return { name, text: undefined, problem: unreadableText(name, why) };
  });
}

function openOf(a: ActInput, held: Held, concluded: boolean): Open {
  const at = new Date(a.d.clock.now()).toISOString();
  const start = held.run.planTasks ?? firstPlanTask(at);
  const record = concluded ? { ...start, task: 'base' as const } : start;
  return { a, held, record, limit: a.order.planTasks?.repairs ?? 0 };
}

export const planTasks: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-plan-tasks')(async (ctx) => {
    const ended = endedOf(a, held);
    if (ended === undefined) return GO;
    const body = await ctx.use(bodyRead(a, held, ended));
    const { text = '' } = body;
    const open = openOf(a, held, ended.handsOff && isNotNeeded(text));
    const early = orderProblem(open, ended.handsOff);
    if (early !== undefined) return ctx.use(refusedStep(open, early, text));
    if (body.text === undefined) {
      const findings = [{ what: body.problem, logs: [], exit: undefined }];
      return ctx.use(refusedStep(open, { kind: 'refused', check: 'body', findings }, text));
    }
    return ctx.use(judged(open, await ctx.use(checkedTask(open, body.name, text))));
  });
