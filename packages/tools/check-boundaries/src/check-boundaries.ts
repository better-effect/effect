import path from 'node:path';
import { isArray, isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import { causeOf, err, ok, op, panic, settle } from '@better-effect/kernel';
import type { Err, Op, Result } from '@better-effect/kernel';
import { mapIoError, readJsonFile } from '@better-effect/tools-io';
import { exportGraph } from './airlocks/boundaries-io.ts';
import { BoundaryCheckError } from './errors.ts';

export interface ProjectNode {
  readonly name: string;
  readonly root: string;
  readonly tags: readonly string[];
}

export interface DependencyEdge {
  readonly source: string;
  readonly target: string;
}

export interface WorkspaceGraph {
  readonly projects: ReadonlyMap<string, ProjectNode>;
  readonly edges: readonly DependencyEdge[];
}

export interface BoundaryRule {
  readonly sourceTag: string;
  readonly allowTags?: readonly string[];
  readonly allowProjects?: readonly string[];
  readonly denyTags?: readonly string[];
}

export const EXTERNAL_PREFIX = 'npm:';

export const WORKSPACE_SCOPE_PREFIX = '@better-effect/';

export const EXIT_OK = 0;

export const EXIT_VIOLATIONS = 1;

export const EXIT_ENVIRONMENT = 2;

type JSONRecord = Readonly<Record<string, unknown>>;

function isStringArray(value: unknown): value is readonly string[] {
  return isArray(value) && value.every((v) => typeof v === 'string');
}

function readString(value: unknown, key: string): string | undefined {
  const field = isRecord(value) ? value[key] : undefined;
  return typeof field === 'string' ? field : undefined;
}

const failed = (message: string): Err<BoundaryCheckError> =>
  err(new BoundaryCheckError({ message }));

function readBoundaryJSON(file: string): Result<unknown, BoundaryCheckError> {
  return mapIoError(
    readJsonFile(file),
    (error) => new BoundaryCheckError({ message: error.message }),
  );
}

function collect<A>(
  results: readonly Result<A, BoundaryCheckError>[],
): Result<readonly A[], BoundaryCheckError> {
  const values: A[] = [];
  for (const result of results) {
    if (result.kind !== 'ok') return result;
    values.push(result.value);
  }
  return ok(values);
}

function parseNode([name, node]: readonly [string, unknown]): Result<
  ProjectNode,
  BoundaryCheckError
> {
  const data = isRecord(node) ? node['data'] : undefined;
  const root = isRecord(data) ? data['root'] : undefined;
  const tags = isRecord(data) ? (data['tags'] ?? []) : undefined;
  if (typeof root !== 'string' || !isStringArray(tags)) {
    return failed(`unexpected graph node shape: ${name}`);
  }
  return ok({ name, root, tags });
}

function parseEdge(
  edge: unknown,
  name: string,
): Result<readonly DependencyEdge[], BoundaryCheckError> {
  const source = readString(edge, 'source');
  const target = readString(edge, 'target');
  if (source === undefined || target === undefined) {
    return failed(`unexpected dependency edge in ${name}`);
  }
  return ok(!target.startsWith(EXTERNAL_PREFIX) && source !== target ? [{ source, target }] : []);
}

function parseEdgeList([name, list]: readonly [string, unknown]): Result<
  readonly (readonly DependencyEdge[])[],
  BoundaryCheckError
> {
  if (!isArray(list)) {
    return failed(`unexpected dependency list: ${name}`);
  }
  return collect(list.map((entry) => parseEdge(entry, name)));
}

export function parseGraph(json: unknown): Result<WorkspaceGraph, BoundaryCheckError> {
  const graph = isRecord(json) ? json['graph'] : undefined;
  const nodes = isRecord(graph) ? graph['nodes'] : undefined;
  const dependencies = isRecord(graph) ? graph['dependencies'] : undefined;
  if (!isRecord(nodes) || !isRecord(dependencies)) {
    return failed('unexpected graph shape: need graph.nodes and graph.dependencies');
  }
  const projects = collect(Object.entries(nodes).map(parseNode));
  if (projects.kind !== 'ok') return projects;
  const lists = collect(Object.entries(dependencies).map(parseEdgeList));
  if (lists.kind !== 'ok') return lists;
  return ok({
    projects: new Map(projects.value.map((project) => [project.name, project])),
    edges: lists.value.flat(2),
  });
}

function optionalList(
  entry: JSONRecord,
  key: string,
  index: number,
): Result<readonly string[] | undefined, BoundaryCheckError> {
  const value = entry[key];
  if (value === undefined || isStringArray(value)) return ok(value);
  return failed(`invalid rules: rule ${String(index)} "${key}" must be a string array`);
}

function parseRule(entry: unknown, index: number): Result<BoundaryRule, BoundaryCheckError> {
  const sourceTag = isRecord(entry) ? entry['sourceTag'] : undefined;
  if (!isRecord(entry) || typeof sourceTag !== 'string') {
    return failed(`invalid rules: rule ${String(index)} needs a string "sourceTag"`);
  }
  const allowTags = optionalList(entry, 'allowTags', index);
  if (allowTags.kind !== 'ok') return allowTags;
  const allowProjects = optionalList(entry, 'allowProjects', index);
  if (allowProjects.kind !== 'ok') return allowProjects;
  const denyTags = optionalList(entry, 'denyTags', index);
  if (denyTags.kind !== 'ok') return denyTags;
  return ok({
    sourceTag,
    ...(allowTags.value === undefined ? {} : { allowTags: allowTags.value }),
    ...(allowProjects.value === undefined ? {} : { allowProjects: allowProjects.value }),
    ...(denyTags.value === undefined ? {} : { denyTags: denyTags.value }),
  });
}

export function parseRules(json: unknown): Result<readonly BoundaryRule[], BoundaryCheckError> {
  const list = isRecord(json) ? json['rules'] : undefined;
  if (!isArray(list)) {
    return failed('invalid rules: expected a "rules" array');
  }
  return collect(list.map(parseRule));
}

function violatesRule(rule: BoundaryRule, target: ProjectNode): boolean {
  const allowedByTag =
    rule.allowTags === undefined || rule.allowTags.some((tag) => target.tags.includes(tag));
  const allowedByName = rule.allowProjects?.includes(target.name) === true;
  const denied = rule.denyTags?.some((tag) => target.tags.includes(tag)) === true;
  return (!allowedByTag && !allowedByName) || denied;
}

export function checkEdges(
  graph: WorkspaceGraph,
  rules: readonly BoundaryRule[],
): readonly string[] {
  const violations: string[] = [];
  for (const edge of graph.edges) {
    const source = graph.projects.get(edge.source);
    const target = graph.projects.get(edge.target);
    if (source === undefined || target === undefined) {
      continue;
    }
    for (const rule of rules) {
      if (source.tags.includes(rule.sourceTag) && violatesRule(rule, target)) {
        violations.push(`${edge.source} -> ${edge.target} violates rule ${rule.sourceTag}`);
      }
    }
  }
  return violations;
}

function countPrefix(tags: readonly string[], prefix: string): number {
  return tags.filter((tag) => tag.startsWith(prefix)).length;
}

export function checkTags(graph: WorkspaceGraph): readonly string[] {
  const problems: string[] = [];
  for (const project of graph.projects.values()) {
    if (countPrefix(project.tags, 'scope:') !== 1) {
      problems.push(`${project.name}: tags must include exactly one scope:* tag`);
    }
    if (project.tags.includes('scope:lib') && countPrefix(project.tags, 'type:') !== 1) {
      problems.push(
        `${project.name}: tags of a scope:lib project must include exactly one type:* tag`,
      );
    }
  }
  return problems;
}

function isOptionalPeer(manifest: unknown, name: string): boolean {
  const meta = isRecord(manifest) ? manifest['peerDependenciesMeta'] : undefined;
  const entry = isRecord(meta) ? meta[name] : undefined;
  return isRecord(entry) && entry['optional'] === true;
}

function disallowedDependencies(manifest: unknown): readonly string[] {
  const found: string[] = [];
  for (const field of ['dependencies', 'peerDependencies']) {
    const section = isRecord(manifest) ? manifest[field] : undefined;
    for (const dependency of isRecord(section) ? Object.keys(section) : []) {
      if (field === 'peerDependencies' && isOptionalPeer(manifest, dependency)) {
        continue;
      }
      if (!dependency.startsWith(WORKSPACE_SCOPE_PREFIX)) {
        found.push(dependency);
      }
    }
  }
  return found;
}

function libraryProjects(graph: WorkspaceGraph): readonly ProjectNode[] {
  return [...graph.projects.values()].filter((project) => project.tags.includes('scope:lib'));
}

export function checkRuntimeDependencies(
  graph: WorkspaceGraph,
  readManifest: (root: string) => unknown,
): readonly string[] {
  const problems: string[] = [];
  for (const project of libraryProjects(graph)) {
    for (const dependency of disallowedDependencies(readManifest(project.root))) {
      problems.push(`${project.name}: runtime dependency ${dependency} is not allowed`);
    }
  }
  return problems;
}

function parseArgs(args: readonly string[]): { graph?: string; rules: string } | string {
  let graph: string | undefined;
  let rules: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    const value = args[index + 1];
    if ((arg === '--graph' || arg === '--rules') && value !== undefined) {
      if (arg === '--graph') {
        graph = value;
      } else {
        rules = value;
      }
      index++;
    } else {
      return `invalid argument: ${arg ?? ''}`;
    }
  }
  if (rules === undefined) return 'missing argument: --rules';
  return graph === undefined ? { rules } : { graph, rules };
}

const loadGraph = (
  file: string | undefined,
  cwd: string,
): Op<Result<WorkspaceGraph, BoundaryCheckError>> =>
  op('loadGraph')(async () => {
    const json = await (file === undefined
      ? exportGraph(cwd)
      : readBoundaryJSON(path.resolve(cwd, file)));
    return json.kind === 'ok' ? parseGraph(json.value) : json;
  });

const loadRules = (
  file: string,
  cwd: string,
): Op<Result<readonly BoundaryRule[], BoundaryCheckError>> =>
  op('loadRules')(async () => {
    const json = readBoundaryJSON(path.resolve(cwd, file));
    return Promise.resolve(json.kind === 'ok' ? parseRules(json.value) : json);
  });

const loadManifests = (
  graph: WorkspaceGraph,
  cwd: string,
): Op<Result<ReadonlyMap<string, unknown>, BoundaryCheckError>> =>
  op('loadManifests')(async () => {
    const roots = libraryProjects(graph).map((project) => project.root);
    const read = collect(
      roots.map((root) => readBoundaryJSON(path.resolve(cwd, root, 'package.json'))),
    );
    if (read.kind !== 'ok') return Promise.resolve(read);
    return Promise.resolve(ok(new Map(roots.map((root, index) => [root, read.value[index]]))));
  });

function report(violations: readonly string[]): number {
  for (const violation of violations) {
    console.error(violation);
  }
  console.log(`boundaries: ${String(violations.length)} violations`);
  return violations.length > 0 ? EXIT_VIOLATIONS : EXIT_OK;
}

const execute = (args: readonly string[], cwd: string): Op<Result<number, BoundaryCheckError>> =>
  op('execute')(async (ctx) => {
    const options = parseArgs(args);
    if (typeof options === 'string') return failed(options);
    const graph = await ctx.use(loadGraph(options.graph, cwd));
    if (graph.kind !== 'ok') return graph;
    const rules = await ctx.use(loadRules(options.rules, cwd));
    if (rules.kind !== 'ok') return rules;
    const manifests = await ctx.use(loadManifests(graph.value, cwd));
    if (manifests.kind !== 'ok') return manifests;
    return ok(
      report([
        ...checkTags(graph.value),
        ...checkEdges(graph.value, rules.value),
        ...checkRuntimeDependencies(graph.value, (root) => manifests.value.get(root)),
      ]),
    );
  });

const program = (args: readonly string[], cwd: string): Op<number, BoundaryCheckError> =>
  op<{ errors: BoundaryCheckError }>('check-boundaries')(async (ctx) => {
    const result = await ctx.use(execute(args, cwd));
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : panic(causeOf(result));
  });

export const main: (args: readonly string[], cwd: string) => Op<number> = (args, cwd) =>
  op('main')(async (ctx) => {
    const outcome = await ctx.use(settle(program(args, cwd)));
    if (outcome.kind === 'ok') return outcome.value;
    console.error(outcomeMessage(outcome));
    return EXIT_ENVIRONMENT;
  });
