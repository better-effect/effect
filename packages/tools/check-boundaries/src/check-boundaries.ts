import { isArray, isRecord } from '@better-effect/kernel/guards';
import { err, notImplemented, ok } from '@better-effect/kernel';
import type { Err, Op, Result } from '@better-effect/kernel';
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

export const DEFAULT_RULES_FILE = 'tools/scripts/boundaries.json';

export const EXTERNAL_PREFIX = 'npm:';

export const WORKSPACE_SCOPE_PREFIX = '@better-effect/';

export const EXIT_OK = 0;

export const EXIT_VIOLATIONS = 1;

export const EXIT_ENVIRONMENT = 2;

type Json = Readonly<Record<string, unknown>>;

function isStringArray(value: unknown): value is readonly string[] {
  return isArray(value) && value.every((v) => typeof v === 'string');
}

function readString(value: unknown, key: string): string | undefined {
  const field = isRecord(value) ? value[key] : undefined;
  return typeof field === 'string' ? field : undefined;
}

const failed = (message: string): Err<BoundaryCheckError> =>
  err(new BoundaryCheckError({ message }));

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
  entry: Json,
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

export const main: (args: readonly string[], cwd: string) => Op<number> = notImplemented;
