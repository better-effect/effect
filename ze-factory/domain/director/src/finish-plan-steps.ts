import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, STOP_CAUSE } from '@better-effect/zf-model';
import type { GateFinding, PlanTask, PlanTaskRecord, StateError } from '@better-effect/zf-model';
import { closedFoldersInPlan, GATE_TOOL_FAULT, planToolGate } from '@better-effect/zf-gates';
import type { GateDeps, GateStep, PlanToolName } from '@better-effect/zf-gates';
import {
  needsProof,
  PROOF_HELP,
  withBaseLine,
  withEmptySections,
} from '@better-effect/zf-work-order';
import type { Held } from './finish-common.ts';
import { planBaseStep } from './finish-gate-plan.ts';
import type { ActInput } from './finish-stage.ts';

export interface TaskInput {
  readonly a: ActInput;
  readonly held: Held;
  readonly deps: GateDeps;
  readonly record: PlanTaskRecord;
  readonly bodyName: string;
  readonly body: string;
  readonly round: number;
}
export type TaskVerdict =
  | { readonly kind: 'pass'; readonly notes?: readonly string[]; readonly body?: string }
  | {
      readonly kind: 'refused';
      readonly check: string;
      readonly findings: readonly GateFinding[];
      readonly base?: string;
      readonly help?: string;
    }
  | { readonly kind: 'ended'; readonly cause: string };
export type TaskStep = (input: TaskInput) => Op<TaskVerdict, StateError>;

const CLOSED_FOLDERS = 'closed-folders';
const PLAN_BASE = 'plan-base';

function verdictOf(step: GateStep, check: string): TaskVerdict {
  switch (step.kind) {
    case 'follow-up':
      return { kind: 'refused', check, findings: step.findings };
    case 'failed':
      return { kind: 'ended', cause: step.cause };
    case 'ok':
      return step.notes === undefined ? { kind: 'pass' } : { kind: 'pass', notes: step.notes };
    case 'nothing-to-push':
      return { kind: 'pass' };
    default:
      return step satisfies never;
  }
}

function baseOf({ a, record }: TaskInput): string {
  return record.base ?? a.order.originMain ?? a.order.mainSha;
}

function toolRun(input: TaskInput, name: PlanToolName, root?: string): Op<TaskVerdict, StateError> {
  return op<{ errors: StateError }>('plan-step-tool')(async (ctx) => {
    const { a, held, deps, round } = input;
    const { d } = a;
    const { runDir } = held.run;
    const file = `plan-task-${String(round)}.md`;
    const text = withBaseLine(input.body, baseOf(input));
    await ctx.use(d.files.write(`${runDir}/logs`, file, text));
    const site = { runDir, round, mainClone: d.mainClone, commands: d.commands };
    const place = root === undefined ? {} : { root };
    const ask = { name, copy: `${runDir}/logs/${file}`, ...place };
    return verdictOf(await ctx.use(planToolGate(deps, site, ask)), name);
  });
}

function tool(name: PlanToolName): TaskStep {
  return (input) => toolRun(input, name);
}

const importers: TaskStep = (input) =>
  op<{ errors: StateError }>('plan-step-importers')(async (ctx) => {
    const { d, r } = input.a;
    const tree = await ctx.use(d.planTree(r.slot, baseOf(input)));
    switch (tree.kind) {
      case 'tree':
        return ctx.use(toolRun(input, 'plan-importers', tree.path));
      case 'failed':
        return { kind: 'ended', cause: `${GATE_TOOL_FAULT}: plan-tasks: ${tree.why}` };
      case 'stopped':
        return { kind: 'ended', cause: STOP_CAUSE };
      default:
        return tree satisfies never;
    }
  });

const closedFolders: TaskStep = ({ a, deps, body }) =>
  op<{ errors: StateError }>('plan-step-closed-folders')(async (ctx) => {
    const file = a.d.commands.closedFolders;
    const step = await ctx.use(closedFoldersInPlan({ git: deps.git, file, text: body }));
    return verdictOf(step, CLOSED_FOLDERS);
  });

function bodyWritten({ a, held, bodyName }: TaskInput, text: string): Op<void, StateError> {
  const file = path.join(held.run.runDir, bodyName);
  return a.d.files.write(path.dirname(file), path.basename(file), text);
}

const emptySections: TaskStep = (input) =>
  op<{ errors: StateError }>('plan-step-empty-sections')(async (ctx) => {
    const { text } = withEmptySections(input.body);
    if (text === input.body) return { kind: 'pass' };
    await ctx.use(bodyWritten(input, text));
    return { kind: 'pass', body: text };
  });

const PATCH_ASK = 'No patch of this run applied and ran.';

const proofGates: TaskStep = ({ a, body }) =>
  op<{ errors: StateError }>('plan-step-proof')(async (ctx) => {
    const ran = await ctx.use(a.d.proofGates(a.r.slot));
    switch (ran.kind) {
      case 'passed':
        return { kind: 'pass' };
      case 'no-patch':
        return needsProof(body)
          ? {
              kind: 'refused',
              check: 'proof-patch',
              findings: [{ what: PATCH_ASK, logs: [], exit: undefined }],
              help: PROOF_HELP,
            }
          : { kind: 'pass' };
      case 'refused':
        return { ...ran, help: PROOF_HELP };
      case 'fault':
        return { kind: 'ended', cause: `${GATE_TOOL_FAULT}: plan-tasks: ${ran.why}` };
      case 'stopped':
        return { kind: 'ended', cause: STOP_CAUSE };
      default:
        return ran satisfies never;
    }
  });

const baseLine: TaskStep = (input) =>
  op<{ errors: StateError }>('plan-step-base-line')(async (ctx) => {
    const { a, held, deps, round, bodyName } = input;
    const text = withBaseLine(input.body, baseOf(input));
    await ctx.use(bodyWritten(input, text));
    const step = await ctx.use(planBaseStep(a, held, deps, { bodyName }, round));
    const verdict = verdictOf(step, PLAN_BASE);
    if (verdict.kind === 'pass') return { ...verdict, body: text };
    if (verdict.kind === 'ended') return verdict;
    const main = await ctx.use(attempt(a.d.git.revParse('origin/main', a.d.mainClone)));
    return main.kind === 'ok' && main.value !== undefined
      ? { ...verdict, base: main.value }
      : verdict;
  });

const PLAN_SHAPE: TaskStep = Object.freeze(tool('plan-shape'));
const PLAN_FILES: TaskStep = Object.freeze(tool('plan-files'));
const PLAN_TESTS: TaskStep = Object.freeze(tool('plan-tests'));

export const TASK_STEPS: Readonly<Record<PlanTask, readonly TaskStep[]>> = Object.freeze({
  facts: Object.freeze([PLAN_SHAPE]),
  design: Object.freeze([PLAN_SHAPE]),
  files: Object.freeze([PLAN_FILES, closedFolders, importers, emptySections]),
  tests: Object.freeze([emptySections, PLAN_TESTS, closedFolders]),
  proof: Object.freeze([emptySections, PLAN_TESTS, proofGates]),
  base: Object.freeze([emptySections, PLAN_TESTS, importers, baseLine]),
});
export const CONCLUSION_STEPS: readonly TaskStep[] = Object.freeze([baseLine]);
