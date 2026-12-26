import { GH_EMPTY_FOLDER, guardedEnv, NO_DENIED, withoutDenied } from '@better-effect/zf-model';
import type { DeniedVariables, Environment } from '@better-effect/zf-model';
import { CI_GATE_COMMANDS, withCiGates } from './gate-ci-names.ts';
import type { CiGateName } from './gate-ci-names.ts';

export type RunGateName =
  | CiGateName
  | 'clean-tree'
  | 'has-commits'
  | 'remote-moved'
  | 'main-merge'
  | 'closed-folders'
  | 'test-ids'
  | 'frozen-paths'
  | 'preflight'
  | 'red-proof'
  | 'red-lint-types'
  | 'lint-types'
  | 'clean-room'
  | 'red-scope'
  | 'vocabulary';
export type GateName = RunGateName | 'plan-base' | 'plan-tasks';
export type PlanToolName = 'plan-shape' | 'plan-files' | 'plan-tests' | 'plan-importers';
export interface GroupLine {
  readonly name: string;
  readonly seconds: number;
  readonly ok: boolean;
}
export const PREFLIGHT_GROUPS: readonly string[] = Object.freeze([
  'build-lint',
  'affected',
  'repository',
  'no-stubs',
]);
export const PREFLIGHT_LOG_DIR = '.nx/preflight-logs';
export const SKIPPED_CLEAN_ROOM = 'clean-room check skipped';
export const RED_SCOPE_UNREAD = 'the approved red-files list was not read';
export const RED_SCOPE_VERDICT: Readonly<RegExp> = Object.freeze(
  /^(?:RED scope \(Q42, Q43\): files outside|red-scope: )/mu,
);
export const CLEAN_ROOM_VERDICT: Readonly<RegExp> = Object.freeze(
  /^clean-room: \d+ shared lines$/mu,
);

export function gatesOf(state: 'red' | 'green'): readonly RunGateName[] {
  return state === 'red'
    ? [
        'clean-tree',
        'has-commits',
        'remote-moved',
        'red-scope',
        'clean-room',
        'vocabulary',
        'preflight',
        'red-lint-types',
      ]
    : [
        'clean-tree',
        'has-commits',
        'remote-moved',
        'main-merge',
        'frozen-paths',
        'clean-room',
        'vocabulary',
        'lint-types',
        'preflight',
      ];
}

function listedGatesOf(state: 'red' | 'green'): readonly RunGateName[] {
  const all = gatesOf(state);
  const early = all.indexOf('remote-moved') + 1;
  const at = all.indexOf('preflight') + 1;
  return state === 'red'
    ? [
        ...all.slice(0, early),
        'main-merge',
        'closed-folders',
        'test-ids',
        ...all.slice(early, at),
        'red-proof',
        ...all.slice(at),
      ]
    : [...all.slice(0, early + 1), 'closed-folders', ...all.slice(early + 1)];
}

export function gatesFor(
  state: 'red' | 'green',
  local: readonly string[] | undefined,
): readonly RunGateName[] {
  return local === undefined
    ? gatesOf(state)
    : withCiGates(state, listedGatesOf(state)).filter((name) => local.includes(name));
}

export function gatesLeftOut(
  state: 'red' | 'green',
  local: readonly string[] | undefined,
): readonly RunGateName[] {
  const kept = gatesFor(state, local);
  return gatesOf(state).filter((name) => !kept.includes(name));
}

export function parsePreflight(stdout: string): readonly GroupLine[] {
  return stdout.split(/\r?\n/u).flatMap((line): readonly GroupLine[] => {
    const match = /^(\S+)\s+(\d+\.\d)s {2}(ok|FAIL)$/u.exec(line);
    return match?.[1] === undefined || match[2] === undefined
      ? []
      : [{ name: match[1], seconds: Number(match[2]), ok: match[3] === 'ok' }];
  });
}

export interface PreflightVerdict {
  readonly missing: readonly string[];
  readonly failing: readonly string[];
}

export function preflightVerdict(
  state: 'red' | 'green',
  groups: readonly GroupLine[],
): PreflightVerdict {
  const named = new Set(groups.map((line) => line.name));
  return {
    missing: PREFLIGHT_GROUPS.filter((name) => !named.has(name)),
    failing: groups
      .filter((line) => !line.ok && !(state === 'red' && line.name === 'no-stubs'))
      .map((line) => line.name),
  };
}

export function groupLogOf(stdout: string, group: string): string {
  const lines = stdout.split(/\r?\n/u);
  const start = lines.findIndex((line) => line.startsWith(`--- ${group} (`));
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('--- '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

export function groupLogFileOf(stdout: string, group: string): string | undefined {
  const header = stdout
    .split(/\r?\n/u)
    .find((line) => line.startsWith(`--- ${group} (`) && line.endsWith(') ---'));
  return header?.slice(`--- ${group} (`.length, -') ---'.length);
}

export function cleanRoomCount(text: string): number | undefined {
  const counts = [...text.matchAll(/^clean-room: (\d+) shared lines$/gmu)];
  const last = counts.at(-1)?.[1];
  return last === undefined ? undefined : Number(last);
}

export function doubledGroups(lines: readonly GroupLine[]): readonly string[] {
  const seen = new Set<string>();
  const doubled = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.name)) doubled.add(line.name);
    seen.add(line.name);
  }
  return [...doubled];
}

export const VOCABULARY_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'run-many',
  '-t',
  'vocabulary',
  '-p',
  'tools',
  '--output-style=static',
]);
export const RED_LINT_TYPES_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'affected',
  '-t',
  'lint,typecheck,build',
  '--base=origin/main',
]);
export const LINT_TYPES_AFFECTED_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'affected',
  '-t',
  'lint,typecheck',
  '--base=origin/main',
  '--output-style=static',
]);
export const LINT_TYPES_REPOSITORY_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'run-many',
  '-t',
  'format-check,changed-lint',
  '-p',
  'tools',
  '--output-style=static',
]);
export const GATE_COMMANDS: Readonly<Partial<Record<GateName, readonly string[]>>> = Object.freeze({
  ...CI_GATE_COMMANDS,
  vocabulary: VOCABULARY_COMMAND,
  'red-lint-types': RED_LINT_TYPES_COMMAND,
  'lint-types': Object.freeze([...LINT_TYPES_REPOSITORY_COMMAND, ...LINT_TYPES_AFFECTED_COMMAND]),
});

export const GATE_LIMIT_MS = 7_200_000;

const NOTHING_TO_LINT: Readonly<RegExp> = Object.freeze(/^changed-lint: 0 files$/mu);

function lintCountsOf(log: string): readonly number[] {
  const counts = [...log.matchAll(/changed-lint: .*?(\d+) findings/gu)].map((match) =>
    Number(match[1]),
  );
  return NOTHING_TO_LINT.test(log) ? [...counts, 0] : counts;
}

export function changedLintCounted(log: string): boolean {
  return lintCountsOf(log).length > 0;
}

export function changedLintPassed(log: string): boolean {
  const counts = lintCountsOf(log);
  return counts.length > 0 && counts.every((count) => count === 0);
}

export function gateOwnEnv(mainClone: string, cacheFolder = '.nx/cache'): Environment {
  return {
    ...guardedEnv({}, `${mainClone}/${cacheFolder}/${GH_EMPTY_FOLDER}`),
    AI_AGENT: 'agent-director',
    NX_CACHE_DIRECTORY: `${mainClone}/${cacheFolder}`,
    NX_DAEMON: 'false',
    NX_NO_CLOUD: 'true',
  };
}

export function gateEnv(
  base: Environment,
  mainClone: string,
  cacheFolder = '.nx/cache',
  denied: DeniedVariables = NO_DENIED,
): Environment {
  return { ...withoutDenied(base, denied), ...gateOwnEnv(mainClone, cacheFolder) };
}

export function sessionPushed(input: {
  readonly remoteHead: string | undefined;
  readonly runCommits: readonly string[];
  readonly directorHead: string;
}): string | undefined {
  const { remoteHead } = input;
  return remoteHead !== undefined &&
    remoteHead !== input.directorHead &&
    input.runCommits.includes(remoteHead)
    ? remoteHead
    : undefined;
}

const ESCAPE_CODE = 27;
const BELL_CODE = 7;
const CHANGED_LINT_TASK = 'tools:changed-lint';
const FAILED_MARK: Readonly<RegExp> = Object.freeze(/^\s*✖\s+nx run (\S+)\s*$/u);
const FULL_LOG: Readonly<RegExp> = Object.freeze(/^\s*full log:\s*(\S.*?)\s*$/u);
const FAILED_LIST_ITEM: Readonly<RegExp> = Object.freeze(/^-\s+(\S+)\s*$/u);
const PASSED_MARK: Readonly<RegExp> = Object.freeze(
  /^[✔✓]\s+nx run tools:changed-lint(?:\s+\[[^\]]*\])?\s*$/mu,
);

export interface FailedTask {
  readonly name: string;
  readonly fullLog: string | undefined;
}

export function uncolored(text: string): string {
  const escape = String.fromCodePoint(ESCAPE_CODE);
  const bell = String.fromCodePoint(BELL_CODE);
  const link = new RegExp(`${escape}\\][^${bell}${escape}]*(?:${bell}|${escape}\\\\)`, 'gu');
  return text.replaceAll(link, '').replaceAll(new RegExp(`${escape}\\[[0-9;?]*[A-Za-z]`, 'gu'), '');
}

function markedTasksOf(lines: readonly string[]): Map<string, string | undefined> {
  const found = new Map<string, string | undefined>();
  for (const [at, line] of lines.entries()) {
    const marked = FAILED_MARK.exec(line)?.[1];
    if (marked === undefined) continue;
    const full = FULL_LOG.exec(lines[at + 1] ?? '')?.[1];
    found.set(marked, full ?? found.get(marked));
  }
  return found;
}

function listedTasksOf(lines: readonly string[]): readonly string[] {
  const start = lines.findIndex((line) => line.trim() === 'Failed tasks:');
  if (start < 0) return [];
  const names: string[] = [];
  for (const line of lines.slice(start + 1).filter((entry) => entry.trim() !== '')) {
    const item = FAILED_LIST_ITEM.exec(line.trim())?.[1];
    if (item === undefined) break;
    names.push(item);
  }
  return names;
}

export function failedTasksOf(log: string): readonly FailedTask[] {
  const lines = uncolored(log).split(/\r?\n/u);
  const found = markedTasksOf(lines);
  for (const name of listedTasksOf(lines)) if (!found.has(name)) found.set(name, undefined);
  return [...found.entries()].map(([name, fullLog]) => ({ name, fullLog }));
}

export function changedLintTaskOf(tasks: readonly FailedTask[]): FailedTask | undefined {
  return tasks.find((task) => task.name === CHANGED_LINT_TASK);
}

export function changedLintRanIn(log: string): boolean {
  const plain = uncolored(log);
  return PASSED_MARK.test(plain) || changedLintCounted(plain);
}

export function changedLintFailedIn(log: string): boolean {
  const plain = uncolored(log);
  return (
    changedLintTaskOf(failedTasksOf(plain)) !== undefined ||
    (changedLintCounted(plain) && !changedLintPassed(plain))
  );
}
