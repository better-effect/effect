import { settleSync } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { agentIDOf, runIDOf } from '@better-effect/zf-model';
import { MANIFEST_PATHS } from './ahead-text.ts';
import { PREPARE_STEPS } from './prepare.ts';

export const POOL_SLOT = 'pool';
export const POOL_FOLDER = 'pool';
export const POOL_FILE = 'pool-prepared';
export const GRAPH_FILE = '.nx/workspace-data/project-graph.json';
export const STEP_PROJECTS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'build-lint': Object.freeze(['lint', 'core']),
  'sync-website': Object.freeze(['website']),
});

const POOL_MARK: Readonly<RegExp> = Object.freeze(/\/pool@\d{8}T\d{6}Z$/u);
const TEST_ONLY: Readonly<RegExp> = Object.freeze(/^test\/|\.spec\.ts$/u);
const PROSE = '.md';

export interface PoolInputs {
  readonly projects: readonly string[];
  readonly steps: Readonly<Record<string, readonly string[]>>;
}
export interface PoolNote extends PoolInputs {
  readonly sha: string;
  readonly at: string;
  readonly modules: string;
}

export const NO_INPUTS: PoolInputs = Object.freeze({
  projects: Object.freeze([]),
  steps: Object.freeze({}),
});

export function poolMarkOf(login: string, machine: string, now: number): string {
  return runIDOf(agentIDOf(login, machine, POOL_SLOT), now);
}

export function isPoolMark(mark: string | undefined): boolean {
  return mark !== undefined && POOL_MARK.test(mark);
}

function recordOf(text: string | undefined): Record<string, unknown> | undefined {
  const parsed = settleSync((): unknown => JSON.parse(text ?? ''));
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : undefined;
}

function rootsOf(nodes: Record<string, unknown>): ReadonlyMap<string, string> {
  const roots = new Map<string, string>();
  for (const [name, node] of Object.entries(nodes)) {
    const data = isRecord(node) ? node['data'] : undefined;
    const root = isRecord(data) ? data['root'] : undefined;
    if (isString(root)) roots.set(name, root);
  }
  return roots;
}

function targetsOf(dependencies: Record<string, unknown>, name: string): readonly string[] {
  const list = dependencies[name];
  return (isArray(list) ? list : []).flatMap((entry) => {
    const target = isRecord(entry) ? entry['target'] : undefined;
    return isString(target) ? [target] : [];
  });
}

function closureOf(
  roots: ReadonlyMap<string, string>,
  dependencies: Record<string, unknown>,
  names: readonly string[],
): readonly string[] {
  const seen = new Set<string>(names);
  for (const name of seen) {
    for (const target of targetsOf(dependencies, name)) if (roots.has(target)) seen.add(target);
  }
  return [...seen].flatMap((name) => roots.get(name) ?? []).toSorted();
}

export function poolInputsOf(graph: string | undefined): PoolInputs {
  const read = recordOf(graph);
  const nodes = read?.['nodes'];
  const dependencies = read?.['dependencies'];
  if (!isRecord(nodes) || !isRecord(dependencies)) return NO_INPUTS;
  const roots = rootsOf(nodes);
  const steps: Record<string, readonly string[]> = {};
  for (const [key, names] of Object.entries(STEP_PROJECTS)) {
    if (names.every((name) => roots.has(name))) steps[key] = closureOf(roots, dependencies, names);
  }
  return { projects: [...roots.values()].filter((root) => root !== '.').toSorted(), steps };
}

export function poolNoteText(note: PoolNote): string {
  return `${JSON.stringify(note)}\n`;
}

function stringsOf(value: unknown): readonly string[] | undefined {
  return isArray(value) && value.every(isString) ? value.filter(isString) : undefined;
}

function stepsIn(value: unknown): Readonly<Record<string, readonly string[]>> | undefined {
  if (!isRecord(value)) return undefined;
  const steps: Record<string, readonly string[]> = {};
  for (const [key, roots] of Object.entries(value)) {
    const list = stringsOf(roots);
    if (list === undefined) return undefined;
    steps[key] = list;
  }
  return steps;
}

export function parsePoolNote(text: string | undefined): PoolNote | undefined {
  const read = recordOf(text);
  if (read === undefined) return undefined;
  const { sha, at, modules } = read;
  const projects = stringsOf(read['projects']);
  const steps = stepsIn(read['steps']);
  if (!isString(sha) || !isString(at) || !isString(modules)) return undefined;
  if (sha === '' || modules === '' || projects === undefined || steps === undefined) {
    return undefined;
  }
  return { sha, at, modules, projects, steps };
}

export function isManifest(path: string): boolean {
  return MANIFEST_PATHS.some((form) =>
    form.startsWith('*') ? path.endsWith(form.slice(1)) : path === form,
  );
}

function ownerOfPath(projects: readonly string[], path: string): string | undefined {
  return projects
    .filter((root) => path.startsWith(`${root}/`))
    .toSorted((left, right) => right.length - left.length)[0];
}

function isInput(note: PoolInputs, roots: readonly string[], path: string): boolean {
  const owner = ownerOfPath(note.projects, path);
  if (owner === undefined) return !path.endsWith(PROSE);
  return roots.includes(owner) && !TEST_ONLY.test(path.slice(owner.length + 1));
}

export function readySteps(note: PoolInputs, changed: readonly string[]): readonly string[] {
  if (changed.some(isManifest)) return [];
  return PREPARE_STEPS.map((step) => step.key).filter((key) => {
    if (!Object.hasOwn(STEP_PROJECTS, key) || changed.length === 0) return true;
    const roots = note.steps[key];
    return roots !== undefined && !changed.some((path) => isInput(note, roots, path));
  });
}
