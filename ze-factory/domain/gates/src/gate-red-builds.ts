import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { Command, GateFinding } from '@better-effect/zf-model';
import { toolFault } from './gate-fault.ts';
import { findingOf } from './gate-findings.ts';
import { batchesOf, commandOf } from './gate-not-run.ts';
import { failedTasksOf } from './gate-parse.ts';
import { judged } from './gate-plain.ts';
import { runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import { isTestTask, projectOf, targetOf } from './gate-spec-parse.ts';
import type { Step } from './gate-types.ts';

const GATE = 'red-proof';
const RSTEST_RUN = 'rstest run';
const CONFIG_FLAG = '--config';
const UNREAD = 'Nx printed no task graph that the gate can read';
const TASK_ID: Readonly<RegExp> = Object.freeze(/^[^:\s]+(?::[^:\s]+)+$/u);

export interface SpecPlace {
  readonly project: string;
  readonly spec: string;
  readonly config: string | undefined;
}

type Fields = Readonly<Record<string, unknown>>;

function fieldsAt(value: unknown, keys: readonly string[]): Fields {
  let at = value;
  for (const key of keys) at = isRecord(at) ? at[key] : undefined;
  return isRecord(at) ? at : {};
}

export function taskGraphOf(text: string): unknown {
  const from = Math.max(text.search(/^\{$/mu), 0);
  const to = text.lastIndexOf('\n}') + 2;
  const parsed = settleSync((): unknown => JSON.parse(text.slice(from, to)));
  const graph = parsed.kind === 'ok' ? parsed.value : undefined;
  const { tasks, dependencies } = fieldsAt(graph, ['tasks']);
  return isRecord(tasks) && isRecord(dependencies) ? graph : undefined;
}

interface Selection {
  readonly filters: readonly string[];
  readonly config: string | undefined;
}

function selectionOf(command: string): Selection | undefined {
  if (!command.startsWith(RSTEST_RUN)) return undefined;
  const text = command.slice(RSTEST_RUN.length).replaceAll(`${CONFIG_FLAG}=`, `${CONFIG_FLAG} `);
  const words = text.split(' ').filter((word) => word !== '');
  const flag = words.indexOf(CONFIG_FLAG);
  const named = flag === -1 ? -1 : flag + 1;
  const filters = words.filter((word, at) => !word.startsWith('-') && at !== named);
  return { filters, config: words[named] };
}

function runsSpec(graph: unknown, task: string, place: SpecPlace): boolean {
  const keys = ['graph', 'nodes', projectOf(task), 'data', 'targets', targetOf(task), 'options'];
  const command = fieldsAt(graph, keys)['command'];
  const selection = typeof command === 'string' ? selectionOf(command) : undefined;
  if (selection === undefined || selection.config !== place.config) return false;
  const { filters } = selection;
  return filters.length === 0 || filters.some((filter) => place.spec.includes(filter));
}

function edgesOf(graph: unknown, task: string): readonly string[] | undefined {
  const found = fieldsAt(graph, ['tasks', 'dependencies'])[task];
  if (!Array.isArray(found)) return undefined;
  const ids = found.flatMap((edge: unknown): readonly string[] => {
    const id = isRecord(edge) ? edge['id'] : undefined;
    return typeof id === 'string' && TASK_ID.test(id) ? [id] : [];
  });
  return ids.length === found.length ? ids : undefined;
}

export function neededTasks(
  graph: unknown,
  places: readonly SpecPlace[],
): readonly string[] | undefined {
  const tests = Object.keys(fieldsAt(graph, ['tasks', 'tasks'])).filter(isTestTask);
  const starts = places.flatMap((place) => {
    const own = tests.filter((task) => projectOf(task) === place.project);
    const running = own.filter((task) => runsSpec(graph, task, place));
    return running.length === 0 ? own : running;
  });
  const needed = new Set<string>();
  for (const task of starts) {
    const ids = edgesOf(graph, task);
    if (ids === undefined) return undefined;
    for (const id of ids) if (!isTestTask(id)) needed.add(id);
  }
  return [...needed];
}

export function graphCommandOf(places: readonly SpecPlace[]): Command {
  const projects = [...new Set(places.map((place) => place.project))].join(',');
  return ['pnpm', 'nx', 'run-many', '-t', 'test,e2e', '-p', projects, '--graph=stdout'];
}

function failedBuilds(_: Gate, ran: Ran): readonly GateFinding[] {
  const names = failedTasksOf(ran.stdout).map((task) => task.name);
  const what = `The builds that the changed specs need failed: ${names.join(', ')}`;
  return [findingOf(what, [ran.log])];
}

function nxRun(g: Gate, name: string, command: Command): Op<{ ran: Ran; step: Step }> {
  return op('gate-red-builds-nx')(async (ctx) => {
    const ran = await ctx.use(runOf(g, name, command, { heavy: true, gate: GATE }));
    return { ran, step: await ctx.use(judged(g, GATE, ran, failedBuilds)) };
  });
}

export function redBuilds(g: Gate, places: readonly SpecPlace[]): Op<Step> {
  return op('gate-red-builds')(async (ctx) => {
    const asked = await ctx.use(nxRun(g, 'red-proof-graph', graphCommandOf(places)));
    if (asked.step.kind !== 'ok') return asked.step;
    const graph = taskGraphOf(asked.ran.stdout);
    const needed = graph === undefined ? undefined : neededTasks(graph, places);
    if (needed === undefined) return toolFault(GATE, UNREAD);
    for (const [at, batch] of batchesOf(needed).entries()) {
      const name = `red-proof-build-${String(at + 1)}`;
      const { step } = await ctx.use(nxRun(g, name, commandOf(batch)));
      if (step.kind !== 'ok') return step;
    }
    return { kind: 'ok' };
  });
}
