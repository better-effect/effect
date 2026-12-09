import { dirname, join, relative, sep } from 'node:path';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

export interface CompanionPaths {
  readonly project: readonly string[];
  readonly repository: readonly string[];
}

export const AIRLOCK_RULE = '@better-effect/airlock-at-edges';

export const COMPANION_RULES: Readonly<Record<string, CompanionPaths>> = Object.freeze({
  [AIRLOCK_RULE]: Object.freeze({
    project: Object.freeze(['tsconfig.spec.json']),
    repository: Object.freeze(['packages/kernel/test/support/classifying-airlock.ts']),
  }),
});

async function repositoryRoot(project: ProjectInfo, ports: Ports): Promise<string | undefined> {
  let directory = project.cwd;
  let found = await ports.fs.exists(join(directory, '.git'));
  while (!found && dirname(directory) !== directory) {
    directory = dirname(directory);
    found = await ports.fs.exists(join(directory, '.git'));
  }
  return found ? directory : undefined;
}

function normalizedPath(root: string, parts: readonly string[]): string {
  return relative(root, join(root, ...parts))
    .split(sep)
    .join('/');
}

function declaredPaths(
  rule: string,
  project: ProjectInfo,
  root: string | undefined,
): readonly string[] {
  const paths = COMPANION_RULES[rule];
  if (paths === undefined) return [];
  const projectPaths = paths.project.map((path) => normalizedPath(project.cwd, [path]));
  const repositoryPaths =
    root === undefined ? [] : paths.repository.map((path) => normalizedPath(root, [path]));
  return [...projectPaths, ...repositoryPaths];
}

function configuredPaths(rule: string): readonly string[] {
  const paths = COMPANION_RULES[rule];
  if (paths === undefined) return [];
  return [...paths.project, ...paths.repository].map((path) => path.split(sep).join('/'));
}

export async function companionsOf(
  findings: readonly CheckFinding[],
  project: ProjectInfo,
  ports: Ports,
): Promise<readonly string[]> {
  const rules = [...new Set(findings.map((finding) => finding.rule))];
  if (rules.length === 0) return [];
  const root = await repositoryRoot(project, ports);
  const candidates = [...new Set(rules.flatMap((rule) => declaredPaths(rule, project, root)))];
  const existing: string[] = [];
  for (const candidate of candidates) {
    if (await ports.fs.exists(join(project.cwd, candidate))) existing.push(candidate);
  }
  return existing.toSorted();
}

export function neededBy(file: string, findings: readonly CheckFinding[]): string | undefined {
  return findings.find((finding) => configuredPaths(finding.rule).includes(file))?.rule;
}

export function companionLine(companions: readonly string[]): string {
  return `check --fix: this batch may also change: ${companions.toSorted().join(', ')}`;
}
