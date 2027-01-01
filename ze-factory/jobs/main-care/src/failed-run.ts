import { stripVTControlCharacters } from 'node:util';
import { oneLineOf } from '@better-effect/zf-job-contract';

export type FailedKind = 'test' | 'gate' | 'step';

export interface NotedKey {
  readonly key: string;
  readonly kind: FailedKind;
  readonly task: string;
  readonly id: string | undefined;
  readonly spec: string | undefined;
}

export interface FailedKey extends NotedKey {
  readonly paths: readonly string[];
}

const STAMP: Readonly<RegExp> = Object.freeze(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/u);
const FAILED_TASK: Readonly<RegExp> = Object.freeze(/^##\[group\]❌\s*(?:> )?(?:nx run )?(.+)$/u);
const FAIL_LINE: Readonly<RegExp> = Object.freeze(/^\s*FAIL\s+(\S+)(?: > (.*))?$/u);
const TEST_ID: Readonly<RegExp> = Object.freeze(
  /^\[([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+[A-Za-z]?)\]/u,
);
const SUMMARY_LINE: Readonly<RegExp> = Object.freeze(/^\s*Test Files/u);
const FILE_END: Readonly<RegExp> = Object.freeze(
  /\.(?:ts|tsx|mts|json|jsonl|md|mdx|yml|yaml|astro|css|snap)$/u,
);
const ERROR_LINE: Readonly<RegExp> = Object.freeze(/^(\S+?):\d+:\d+\s+(\S.*)$/u);
const REPEAT_STEP = 'Every job succeeded';
const TITLE_MAX = 80;
const TASK_MAX = 200;

interface Found {
  readonly named: NotedKey;
  readonly paths: Set<string>;
}

interface Task {
  readonly name: string;
  readonly paths: Set<string>;
  error: string | undefined;
  tests: number;
}

interface Walk {
  readonly found: Map<string, Found>;
  task: Task | undefined;
  test: Set<string> | undefined;
  depth: number;
}

const safe = (text: string, max: number): string =>
  oneLineOf(text.replaceAll('`', "'"), max).trimEnd();

const cleanOf = (line: string): string =>
  stripVTControlCharacters(line.replace(STAMP, '')).trimEnd();

function pathsIn(line: string): readonly string[] {
  return line
    .split(/[^\w@./-]+/u)
    .map((word) => word.replace(/^\.\//u, '').replace(/\.+$/u, ''))
    .filter((word) => FILE_END.test(word) && !word.includes('node_modules'));
}

function addPaths(into: Set<string>, line: string): void {
  for (const path of pathsIn(line)) into.add(path);
}

function foundOf(walk: Walk, named: NotedKey): Set<string> {
  const known = walk.found.get(named.key);
  if (known !== undefined) return known.paths;
  const paths = new Set<string>();
  walk.found.set(named.key, { named, paths });
  return paths;
}

function errorOf(line: string): string | undefined {
  const [, file = '', text = ''] = ERROR_LINE.exec(line) ?? [];
  return FILE_END.test(file) ? `${safe(file, TASK_MAX)} ${safe(text, TITLE_MAX)}` : undefined;
}

function testKeyOf(task: string, file: string, title: string | undefined): NotedKey {
  const spec = safe(file, TASK_MAX);
  const parts = title?.split(' > ') ?? [];
  const id = parts.map((part) => TEST_ID.exec(part)?.[1]).findLast((found) => found !== undefined);
  const last = parts.at(-1);
  const named = last === undefined ? spec : `${spec} > ${safe(last, TITLE_MAX)}`;
  return { key: `test ${task} ${id ?? named}`, kind: 'test', task, id, spec };
}

function noteError(task: Task, line: string): void {
  const error = errorOf(line);
  if (error !== undefined && (task.error === undefined || error < task.error)) task.error = error;
}

function closeTask(walk: Walk): void {
  const { task } = walk;
  walk.task = undefined;
  walk.test = undefined;
  if (task === undefined || task.tests > 0) return;
  const named: NotedKey = {
    key: ['gate', task.name, task.error].filter((part) => part !== undefined).join(' '),
    kind: 'gate',
    task: task.name,
    id: undefined,
    spec: undefined,
  };
  const paths = foundOf(walk, named);
  for (const path of task.paths) paths.add(path);
}

function openTask(walk: Walk, line: string): void {
  const name = FAILED_TASK.exec(line)?.[1];
  if (name === undefined) return;
  walk.task = { name: safe(name, TASK_MAX), paths: new Set(), error: undefined, tests: 0 };
  walk.depth = 1;
}

function inTask(walk: Walk, task: Task, line: string): void {
  if (line.startsWith('##[group]')) walk.depth += 1;
  if (line.startsWith('##[endgroup]')) walk.depth -= 1;
  if (walk.depth === 0) {
    closeTask(walk);
    return;
  }
  const failed = FAIL_LINE.exec(line);
  if (failed !== null) {
    task.tests += 1;
    walk.test = foundOf(walk, testKeyOf(task.name, failed[1] ?? '', failed[2]));
  } else if (SUMMARY_LINE.test(line)) walk.test = undefined;
  noteError(task, line);
  addPaths(walk.test ?? task.paths, line);
}

function stepKeyOf(step: string): FailedKey {
  const name = safe(step.split(' (')[0] ?? '', TASK_MAX);
  return {
    key: `step ${name}`,
    kind: 'step',
    task: name,
    id: undefined,
    spec: undefined,
    paths: [],
  };
}

export function failedKeysOf(log: string, step: string): readonly FailedKey[] {
  if (step === REPEAT_STEP) return [];
  const walk: Walk = { found: new Map(), task: undefined, test: undefined, depth: 0 };
  for (const line of log.split('\n').map(cleanOf)) {
    if (walk.task === undefined) openTask(walk, line);
    else inTask(walk, walk.task, line);
  }
  closeTask(walk);
  if (walk.found.size === 0) return [stepKeyOf(step)];
  return [...walk.found.values()].map(({ named, paths }) => ({ ...named, paths: [...paths] }));
}

const RULE_ID = Object.freeze(/^(?:@[a-z0-9-]+\/)?[a-z0-9-]+(?:\/[a-z0-9-]+)?$/u);
export function ruleId(value: string): boolean {
  return value !== 'parse' && RULE_ID.test(value);
}

export function lintRulesOf(log: string): readonly string[] {
  const ids = new Set<string>();
  const groups: boolean[] = [];
  for (const raw of log.split('\n')) {
    const line = cleanOf(raw);
    if (line.startsWith('##[group]')) {
      const name = FAILED_TASK.exec(line)?.[1];
      groups.push(name === undefined ? groups.at(-1) === true : name.includes('changed-lint'));
    } else if (line.startsWith('##[endgroup]')) groups.pop();
    else if (groups.at(-1) === true) {
      const id = ruleFrom(line);
      if (id !== undefined && ruleId(id)) ids.add(id);
    }
  }
  return [...ids];
}

function ruleFrom(line: string): string | undefined {
  return ERROR_LINE.exec(line)?.[2]?.split(/\s/u, 1)[0];
}
