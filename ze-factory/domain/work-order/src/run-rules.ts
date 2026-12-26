import type { ResultRequest } from '@better-effect/zf-model';

export const RUN_TARGETS: readonly string[] = Object.freeze([
  'test',
  'typecheck',
  'lint',
  'build',
  'changed-lint',
]);
export const RUN_TARGET_WORDS = '^[a-z][a-z0-9-]{0,65}$';
const TARGET_PATTERN: Readonly<RegExp> = Object.freeze(new RegExp(RUN_TARGET_WORDS, 'u'));
const TEST_GROUP: Readonly<RegExp> = Object.freeze(/^test-[a-z][a-z0-9-]{0,60}$/u);
export const MAX_RUN_SPECS = 10;
export const PATCH_MAX = 262_144;
const SPEC_PATTERN: Readonly<RegExp> = Object.freeze(/^[\w@][\w@.-]*(?:\/[\w@.-]+)*\.spec\.ts$/u);
const PROJECT_PATTERN: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9._-]{0,99}$/u);
const AT_PATTERN: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{7,40}$/u);

export const RUN_TESTS_ALLOWED = `\`run-tests\` names 1 to ${String(MAX_RUN_SPECS)} spec paths, each relative to the root of the repository, each ending in \`.spec.ts\`, with no \`..\`, no absolute path and no word that starts with \`-\`. The optional \`at\` is a commit of the branch, written as 7 to 40 hex characters. The optional \`patch\` is a git unified diff of at most ${String(PATCH_MAX)} bytes: the agent-director applies it in a scratch worktree before the run.`;

function targetAllowed(targets: readonly string[]): string {
  return `\`run-target\` names one \`target\` of ${targets.join(', ')}, or a test group \`test-<name>\`, and one \`project\` that Nx lists (\`pnpm nx show projects\`${pairNote(targets)}). The optional \`base\` and \`patch\` are those of \`run-tests\`.`;
}

export function pairNote(targets: readonly string[] = RUN_TARGETS): string {
  return targets.some((entry) => entry.includes(':'))
    ? '; an entry `a:b` allows the target `b` of the project `a` only'
    : '';
}

export function targetNamesText(targets: readonly string[] = RUN_TARGETS): string {
  return `${targets.map((entry) => `\`${entry}\``).join(', ')} or a test group \`test-<name>\``;
}

export function specProblem(spec: string): string | undefined {
  if (spec.startsWith('/') || /^[A-Za-z]:/u.test(spec)) return `${spec}: an absolute path`;
  if (spec.split('/').some((part) => part === '..' || part === '.')) {
    return `${spec}: a path with \`..\` or \`.\``;
  }
  if (spec.startsWith('-')) return `${spec}: an option word`;
  if (!SPEC_PATTERN.test(spec)) {
    return `${spec}: not a relative path of a \`.spec.ts\` file`;
  }
  return undefined;
}

export function atProblem(at: string): string | undefined {
  return AT_PATTERN.test(at) ? undefined : `${at}: not 7 to 40 hex characters`;
}

export function projectProblem(project: string): string | undefined {
  return PROJECT_PATTERN.test(project) ? undefined : `${project}: not a project name`;
}

export function targetProblem(
  target: string,
  project: string,
  targets: readonly string[] = RUN_TARGETS,
): string | undefined {
  const isListed = targets.includes(target) || targets.includes(`${project}:${target}`);
  return TEST_GROUP.test(target) || (TARGET_PATTERN.test(target) && isListed)
    ? undefined
    : `${target}: not one of ${targets.join(', ')} or a test group test-<name>`;
}

export interface RunTestsFields {
  readonly specs: readonly string[];
  readonly at?: string | undefined;
  readonly base?: string | undefined;
  readonly patch?: string | undefined;
}

export interface RunTargetFields {
  readonly target: string;
  readonly project: string;
  readonly patch?: string | undefined;
}

export function runTestsProblems(request: RunTestsFields): readonly string[] {
  const found: (string | undefined)[] = [
    request.specs.length === 0 ? 'no spec is named' : undefined,
    request.specs.length > MAX_RUN_SPECS
      ? `${String(request.specs.length)} specs are named`
      : undefined,
    ...request.specs.map(specProblem),
    request.at === undefined ? undefined : atProblem(request.at),
    request.patch === '' ? 'the patch is empty' : undefined,
    request.at !== undefined && request.base !== undefined
      ? 'at and base go not together'
      : undefined,
  ];
  const own = found.filter((item): item is string => item !== undefined);
  return own.length === 0 ? [] : [`${own.join('; ')}. ${RUN_TESTS_ALLOWED}`];
}

export function runTargetProblems(
  request: RunTargetFields,
  targets: readonly string[] = RUN_TARGETS,
): readonly string[] {
  const own = [
    targetProblem(request.target, request.project, targets),
    projectProblem(request.project),
    request.patch === '' ? 'the patch is empty' : undefined,
  ].filter((item): item is string => item !== undefined);
  return own.length === 0 ? [] : [`${own.join('; ')}. ${targetAllowed(targets)}`];
}

export interface ReportNames {
  readonly report: string;
  readonly prefix: string;
}

export function namesOfRound(round: number, ordinal = 1): ReportNames {
  const tail = ordinal === 1 ? '' : `-${String(ordinal)}`;
  return Object.freeze({
    report: `test-report-r${String(round)}${tail}.md`,
    prefix: `r${String(round)}${tail}-`,
  });
}

export function targetLogName(
  round: number,
  ordinal: number,
  project: string,
  target: string,
): string {
  return `target-runs/r${String(round)}-${String(ordinal)}-${project}-${target}.log`;
}

function problemsOfRequest(
  request: ResultRequest,
  targets: readonly string[] | undefined,
): readonly string[] {
  if (request.kind === 'run-tests') return runTestsProblems(request);
  return request.kind === 'run-target' ? runTargetProblems(request, targets) : [];
}

export function runRequestProblemsOf(
  requests: readonly ResultRequest[],
  targets?: readonly string[],
): readonly { readonly path: string; readonly message: string }[] {
  return requests.flatMap((request, index) =>
    problemsOfRequest(request, targets).map((message) => ({
      path: `/requests/${String(index)}`,
      message,
    })),
  );
}
