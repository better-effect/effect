import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { argv } from 'node:process';
import { NamedError, panic, settleSync } from '@better-effect/kernel';

export class BoundaryShapeError extends NamedError('BoundaryShapeError')<{
  readonly message: string;
}> {}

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

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((v: unknown) => typeof v === 'string');
}

function readString(value: unknown, key: string): string | undefined {
  const field = isRecord(value) ? value[key] : undefined;
  return typeof field === 'string' ? field : undefined;
}

function parseNodes(nodes: Json): Map<string, ProjectNode> {
  const projects = new Map<string, ProjectNode>();
  for (const [name, node] of Object.entries(nodes)) {
    const data = isRecord(node) ? node['data'] : undefined;
    const root = isRecord(data) ? data['root'] : undefined;
    const tags = isRecord(data) ? (data['tags'] ?? []) : undefined;
    if (typeof root !== 'string' || !isStringArray(tags)) {
      return panic(new BoundaryShapeError({ message: `unexpected graph node shape: ${name}` }));
    }
    projects.set(name, { name, root, tags });
  }
  return projects;
}

function parseEdge(edge: unknown, name: string): DependencyEdge | undefined {
  const source = readString(edge, 'source');
  const target = readString(edge, 'target');
  if (source === undefined || target === undefined) {
    return panic(new BoundaryShapeError({ message: `unexpected dependency edge in ${name}` }));
  }
  return !target.startsWith(EXTERNAL_PREFIX) && source !== target ? { source, target } : undefined;
}

function parseEdges(dependencies: Json): DependencyEdge[] {
  const edges: DependencyEdge[] = [];
  for (const [name, list] of Object.entries(dependencies)) {
    if (!Array.isArray(list)) {
      return panic(new BoundaryShapeError({ message: `unexpected dependency list: ${name}` }));
    }
    const entries: readonly unknown[] = list;
    for (const entry of entries) {
      const edge = parseEdge(entry, name);
      if (edge !== undefined) {
        edges.push(edge);
      }
    }
  }
  return edges;
}

export function parseGraph(json: unknown): WorkspaceGraph {
  const graph = isRecord(json) ? json['graph'] : undefined;
  const nodes = isRecord(graph) ? graph['nodes'] : undefined;
  const dependencies = isRecord(graph) ? graph['dependencies'] : undefined;
  if (!isRecord(nodes) || !isRecord(dependencies)) {
    return panic(
      new BoundaryShapeError({
        message: 'unexpected graph shape: need graph.nodes and graph.dependencies',
      }),
    );
  }
  return { projects: parseNodes(nodes), edges: parseEdges(dependencies) };
}

export function parseRules(json: unknown): readonly BoundaryRule[] {
  const list = isRecord(json) ? json['rules'] : undefined;
  if (!Array.isArray(list)) {
    return panic(new BoundaryShapeError({ message: 'invalid rules: expected a "rules" array' }));
  }
  const entries: readonly unknown[] = list;
  return entries.map((entry, index): BoundaryRule => {
    const sourceTag = isRecord(entry) ? entry['sourceTag'] : undefined;
    if (!isRecord(entry) || typeof sourceTag !== 'string') {
      return panic(
        new BoundaryShapeError({
          message: `invalid rules: rule ${String(index)} needs a string "sourceTag"`,
        }),
      );
    }
    const optional = (key: string): readonly string[] | undefined => {
      const value = entry[key];
      if (value === undefined) {
        return undefined;
      }
      if (!isStringArray(value)) {
        return panic(
          new BoundaryShapeError({
            message: `invalid rules: rule ${String(index)} "${key}" must be a string array`,
          }),
        );
      }
      return value;
    };
    const allowTags = optional('allowTags');
    const allowProjects = optional('allowProjects');
    const denyTags = optional('denyTags');
    return {
      sourceTag,
      ...(allowTags === undefined ? {} : { allowTags }),
      ...(allowProjects === undefined ? {} : { allowProjects }),
      ...(denyTags === undefined ? {} : { denyTags }),
    };
  });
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

export function checkRuntimeDependencies(
  graph: WorkspaceGraph,
  readManifest: (root: string) => unknown,
): readonly string[] {
  const problems: string[] = [];
  for (const project of graph.projects.values()) {
    if (!project.tags.includes('scope:lib')) {
      continue;
    }
    for (const dependency of disallowedDependencies(readManifest(project.root))) {
      problems.push(`${project.name}: runtime dependency ${dependency} is not allowed`);
    }
  }
  return problems;
}

function parseArgs(args: readonly string[]): { graph?: string; rules: string } | string {
  let graph: string | undefined;
  let rules = DEFAULT_RULES_FILE;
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
  return graph === undefined ? { rules } : { graph, rules };
}

function readJsonFile(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function loadGraphJson(graphFile: string | undefined, cwd: string): unknown {
  if (graphFile !== undefined) {
    return readJsonFile(path.resolve(cwd, graphFile));
  }
  const file = path.join(tmpdir(), `be-graph-${String(process.pid)}.json`);
  try {
    execFileSync('pnpm', ['nx', 'graph', `--file=${file}`], {
      cwd,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return readJsonFile(file);
  } finally {
    rmSync(file, { force: true });
  }
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const options = parseArgs(args);
  if (typeof options === 'string') {
    console.error(options);
    return Promise.resolve(2);
  }
  const loaded = settleSync(() => {
    const graph = parseGraph(loadGraphJson(options.graph, cwd));
    const rules = parseRules(readJsonFile(path.resolve(cwd, options.rules)));
    const problems = checkRuntimeDependencies(graph, (root) =>
      readJsonFile(path.resolve(cwd, root, 'package.json')),
    );
    return { graph, rules, problems };
  });
  if (loaded.kind !== 'ok') {
    const thrown = loaded.kind === 'defect' ? loaded.defect : loaded;
    console.error(thrown instanceof Error ? thrown.message : String(thrown));
    return Promise.resolve(2);
  }
  const { graph, rules, problems } = loaded.value;
  const violations = [...checkTags(graph), ...checkEdges(graph, rules), ...problems];
  for (const violation of violations) {
    console.error(violation);
  }
  console.log(`boundaries: ${String(violations.length)} violations`);
  return Promise.resolve(violations.length > 0 ? 1 : 0);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
