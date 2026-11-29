import { argv } from 'node:process';

/** Stub body shared by all unimplemented exports. */
function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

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

/** Throws on a bad shape; drops `npm:*` targets and self edges. */
export function parseGraph(json: unknown): WorkspaceGraph {
  return notImplemented(json);
}

export function parseRules(json: unknown): readonly BoundaryRule[] {
  return notImplemented(json);
}

export function checkEdges(
  graph: WorkspaceGraph,
  rules: readonly BoundaryRule[],
): readonly string[] {
  return notImplemented(graph, rules);
}

export function checkTags(graph: WorkspaceGraph): readonly string[] {
  return notImplemented(graph);
}

export function checkRuntimeDependencies(
  graph: WorkspaceGraph,
  readManifest: (root: string) => unknown,
): readonly string[] {
  return notImplemented(graph, readManifest);
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return notImplemented(args, cwd);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
