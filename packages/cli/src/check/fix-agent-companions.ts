import { dirname, join, relative, sep } from 'node:path';
import { settleSync } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

export interface CompanionPaths {
  readonly project: readonly string[];
  readonly repository: readonly string[];
}

export type CompanionRules = Readonly<Record<string, CompanionPaths>>;

export const AIRLOCK_RULE = '@better-effect/airlock-at-edges';

export const COMPANION_KEY = 'better-effect';

export const COMPANIONS_FIELD = 'companions';

export const MANIFEST = 'package.json';

export const COMPANION_RULES: CompanionRules = Object.freeze({
  [AIRLOCK_RULE]: Object.freeze({
    project: Object.freeze(['tsconfig.spec.json']),
    repository: Object.freeze([]),
  }),
});

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function slashed(path: string): string {
  return path.split(sep).join('/');
}

export async function repositoryRoot(cwd: string, ports: Ports): Promise<string> {
  let directory = cwd;
  let found = await ports.fs.exists(join(directory, '.git'));
  while (!found && dirname(directory) !== directory) {
    directory = dirname(directory);
    found = await ports.fs.exists(join(directory, '.git'));
  }
  return found ? directory : cwd;
}

export async function listedCompanions(root: string, ports: Ports): Promise<unknown> {
  const file = join(root, MANIFEST);
  if (!(await ports.fs.exists(file))) return undefined;
  const text = await ports.fs.readText(file);
  const parsed = settleSync((): unknown => JSON.parse(text));
  const manifest: unknown = parsed.kind === 'ok' ? parsed.value : undefined;
  return fieldOf(fieldOf(manifest, COMPANION_KEY), COMPANIONS_FIELD);
}

function inProject(cwd: string, root: string, path: string): readonly string[] {
  const local = slashed(relative(cwd, join(root, path)));
  return local === '' || local.startsWith('../') || local === '..' ? [] : [local];
}

export async function companionRules(project: ProjectInfo, ports: Ports): Promise<CompanionRules> {
  const root = await repositoryRoot(project.cwd, ports);
  const listed = await listedCompanions(root, ports);
  const rules: Record<string, CompanionPaths> = {};
  for (const [rule, builtIn] of Object.entries(COMPANION_RULES)) {
    const repository = stringsOf(fieldOf(listed, rule)).flatMap((path) =>
      inProject(project.cwd, root, path),
    );
    rules[rule] = {
      project: builtIn.project.map((path) =>
        slashed(relative(project.cwd, join(project.cwd, path))),
      ),
      repository: [...builtIn.repository, ...repository],
    };
  }
  return rules;
}

function pathsOf(rules: CompanionRules, rule: string): readonly string[] {
  const paths = rules[rule];
  return paths === undefined ? [] : [...paths.project, ...paths.repository];
}

export function companionPaths(
  findings: readonly CheckFinding[],
  rules: CompanionRules,
): readonly string[] {
  const named = [...new Set(findings.map((finding) => finding.rule))];
  return [...new Set(named.flatMap((rule) => pathsOf(rules, rule)))].toSorted();
}

export async function companionsOf(
  findings: readonly CheckFinding[],
  project: ProjectInfo,
  ports: Ports,
): Promise<readonly string[]> {
  if (findings.length === 0) return [];
  const candidates = companionPaths(findings, await companionRules(project, ports));
  const existing: string[] = [];
  for (const candidate of candidates) {
    if (await ports.fs.exists(join(project.cwd, candidate))) existing.push(candidate);
  }
  return existing.toSorted();
}

export function neededBy(
  file: string,
  findings: readonly CheckFinding[],
  rules: CompanionRules,
): string | undefined {
  return findings.find((finding) => pathsOf(rules, finding.rule).includes(file))?.rule;
}

export function companionLine(companions: readonly string[]): string {
  return `check --fix: this batch may also change: ${companions.toSorted().join(', ')}`;
}
