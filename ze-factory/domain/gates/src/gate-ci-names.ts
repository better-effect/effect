export type RepositoryGateName = 'red-coverage' | 'green-repository' | 'repo-checks';
export type CiGateName = 'api-report' | 'red-repository' | RepositoryGateName;

export const API_REPORT_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'affected',
  '-t',
  'api-report',
  '--base=origin/main',
  '--output-style=static',
]);
export const RED_REPOSITORY_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'run-many',
  '-t',
  'format-check,changed-lint',
  '-p',
  'tools',
  '--output-style=static',
]);
export const RED_COVERAGE_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'run-many',
  '-t',
  'behaviour-coverage',
  '-p',
  'tools',
  '--output-style=static',
]);
export const GREEN_REPOSITORY_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'run-many',
  '-t',
  'jscpd,behaviour-coverage,banned-words,generated-paths,lint-rule-rows,docs-samples',
  '-p',
  'tools',
  '--output-style=static',
]);
export const DOCS_SAMPLES_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'run-many',
  '-t',
  'docs-samples',
  '-p',
  'tools',
  '--output-style=static',
]);
export const REPO_CHECKS_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'run',
  'tools-repo-checks:test',
  '--output-style=static',
]);
export const CI_GATE_COMMANDS: Readonly<Record<CiGateName, readonly string[]>> = Object.freeze({
  'api-report': API_REPORT_COMMAND,
  'red-repository': RED_REPOSITORY_COMMAND,
  'red-coverage': RED_COVERAGE_COMMAND,
  'green-repository': GREEN_REPOSITORY_COMMAND,
  'repo-checks': REPO_CHECKS_COMMAND,
});

const GREEN_GATES: readonly CiGateName[] = Object.freeze([
  'api-report',
  'green-repository',
  'repo-checks',
]);

export function withCiGates<Name extends string>(
  state: 'red' | 'green',
  names: readonly Name[],
): readonly (Name | CiGateName)[] {
  if (state === 'red') return [...names, 'red-repository', 'red-coverage'];
  const last = names.at(-1);
  return last === 'preflight'
    ? [...names.slice(0, -1), ...GREEN_GATES, last]
    : [...names, ...GREEN_GATES];
}
