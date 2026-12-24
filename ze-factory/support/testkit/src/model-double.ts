import type { ResultEffect, ResultFile } from '@better-effect/zf-model';

export interface DoubleOrder {
  readonly runId: string;
  readonly agentId: string;
  readonly model: string;
  readonly issue: { readonly number: number };
}

export function isDoubleOrder(value: unknown): value is DoubleOrder {
  if (typeof value !== 'object' || value === null) return false;
  const issue: unknown = Reflect.get(value, 'issue');
  return (
    typeof Reflect.get(value, 'runId') === 'string' &&
    typeof Reflect.get(value, 'agentId') === 'string' &&
    typeof Reflect.get(value, 'model') === 'string' &&
    typeof issue === 'object' &&
    issue !== null &&
    typeof Reflect.get(issue, 'number') === 'number'
  );
}

export type DoubleScript =
  | 'handoff'
  | 'complete'
  | 'needs-input-then-handoff'
  | 'invalid'
  | 'silent'
  | 'other-run';

export interface DoubleOutput {
  readonly result: string | undefined;
  readonly files: Readonly<Record<string, string>>;
}

const BODY_FILE = 'bodies/0.md';

function readyBody(order: DoubleOrder): string {
  return `PLAN READY round=1 planner=${order.agentId} model=${order.model}`;
}

function handoffEffects(): readonly ResultEffect[] {
  return [
    { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: BODY_FILE },
    { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
  ];
}

function resultOf(order: DoubleOrder, patch: Partial<ResultFile>): ResultFile {
  return {
    version: 1,
    runId: order.runId,
    outcome: 'completed',
    releaseReason: 'done',
    step: 'read-the-route',
    summary: 'the model double finished',
    effects: [],
    trace: { read: [], offPath: [] },
    ...patch,
  };
}

function handoff(order: DoubleOrder): DoubleOutput {
  return {
    result: JSON.stringify(
      resultOf(order, {
        outcome: 'handed-off',
        releaseReason: 'handoff',
        verification: 'the model double read the item and wrote the plan body',
        effects: handoffEffects(),
      }),
    ),
    files: { [BODY_FILE]: readyBody(order) },
  };
}

function askForInput(order: DoubleOrder): DoubleOutput {
  const asked: ResultFile = {
    version: 1,
    runId: order.runId,
    outcome: 'needs-input',
    step: 'read-the-route',
    summary: 'the model double asks for the issue',
    effects: [],
    requests: [{ kind: 'issue', number: order.issue.number }],
    trace: { read: [], offPath: [] },
  };
  return { result: JSON.stringify(asked), files: {} };
}

export function modelDouble(order: DoubleOrder, script: DoubleScript, turn: number): DoubleOutput {
  switch (script) {
    case 'handoff':
      return handoff(order);
    case 'complete':
      return { result: JSON.stringify(resultOf(order, {})), files: {} };
    case 'needs-input-then-handoff':
      return turn === 1 ? askForInput(order) : handoff(order);
    case 'invalid':
      return { result: '{"not":"a result"}', files: {} };
    case 'silent':
      return { result: undefined, files: {} };
    case 'other-run':
      return {
        result: JSON.stringify(resultOf({ ...order, runId: `${order.runId}-other` }, {})),
        files: {},
      };
    default:
      return script satisfies never;
  }
}
