import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { BoundaryCheckError } from './errors.ts';

export { BoundaryCheckError } from './errors.ts';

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

export const parseGraph: (json: unknown) => Result<WorkspaceGraph, BoundaryCheckError> =
  notImplemented;

export const parseRules: (json: unknown) => Result<readonly BoundaryRule[], BoundaryCheckError> =
  notImplemented;

export const checkEdges: (
  graph: WorkspaceGraph,
  rules: readonly BoundaryRule[],
) => readonly string[] = notImplemented;

export const checkTags: (graph: WorkspaceGraph) => readonly string[] = notImplemented;

export const checkRuntimeDependencies: (
  graph: WorkspaceGraph,
  readManifest: (root: string) => unknown,
) => readonly string[] = notImplemented;

export const main: (args: readonly string[], cwd: string) => Promise<number> = notImplemented;
