export const PLAN_TASKS = Object.freeze([
  'facts',
  'design',
  'files',
  'tests',
  'proof',
  'base',
] as const);
export type PlanTask = (typeof PLAN_TASKS)[number];
export type NamedPlanTask = Exclude<PlanTask, 'base'>;

export interface PlanTaskSpan {
  readonly task: PlanTask;
  readonly seconds: number;
  readonly repairs: number;
}
export interface PlanTaskRecord {
  readonly task: PlanTask;
  readonly at: string;
  readonly repairs: number;
  readonly base?: string;
  readonly done: readonly PlanTaskSpan[];
}

export interface PlanTasksConfig {
  readonly enabled: boolean;
  readonly repairs: number;
  readonly proofMinutes: number;
}
export const DEFAULT_PLAN_TASKS: PlanTasksConfig = Object.freeze({
  enabled: false,
  repairs: 2,
  proofMinutes: 10,
});

const SECOND_MS = 1000;

export function firstPlanTask(at: string): PlanTaskRecord {
  return { task: 'facts', at, repairs: 0, done: [] };
}

export function nextPlanTask(task: PlanTask): PlanTask | undefined {
  return PLAN_TASKS[PLAN_TASKS.indexOf(task) + 1];
}

export function planTaskSpans(record: PlanTaskRecord, now: number): readonly PlanTaskSpan[] {
  const { task, at, repairs, done } = record;
  if (done.some((span) => span.task === task)) return done;
  const seconds = Math.max(0, Math.round((now - Date.parse(at)) / SECOND_MS));
  return [...done, { task, seconds, repairs }];
}
