import { causeOf, err, ok, op, panic, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { git, SHORT_SHA_LENGTH } from '@better-effect/tools-io/git';
import type { GitError } from '@better-effect/tools-io/git';
import { getJson } from '@better-effect/tools-io/github-io';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export const VERDICT_CONTEXT = 'review/verdict';
export const GITHUB_API_ORIGIN = 'https://api.github.com';
export const EXIT_PASS = 0;
export const EXIT_MISSING = 1;
export const EXIT_UNREADABLE = 2;
export const REPOSITORY_PATTERN = Object.freeze(/^[\w.-]+\/[\w.-]+$/u);
export const SHA_PATTERN = Object.freeze(/^[0-9a-f]{40,64}$/u);
export const PR_NUMBER_PATTERN = Object.freeze(/^[1-9]\d*$/u);
export const PR_NUMBER_VARIABLE = 'VERDICT_PR_NUMBER';
export const SUFFIX_NUMBER_PATTERN = Object.freeze(/\(#(\d+)\)\s*$/u);
export const MERGE_NUMBER_PATTERN = Object.freeze(/^Merge pull request #(\d+)(?:\s|$)/u);
export const STATUS_PAGE_SIZE = 100;
export const STATE_SUCCESS = 'success';
export const STATE_NONE = 'none';
export const LINE_PREFIX = 'queue-verdict:';
export const REVIEWER_FIX =
  'Fix: the code reviewer sets review/verdict success after VERDICT: APPROVED (ai-sdlc/responsibilities/code-review/set-the-verdict-status.md); queue the pull request after that.';

export interface QueueEnvironment {
  readonly repository: string;
  readonly token: string;
  readonly baseSha: string;
  readonly headSha: string;
}

export interface QueueSources {
  readonly subjects: readonly string[];
  readonly getJson: (
    origin: string,
    path: string,
    token: string,
  ) => Promise<Result<unknown, ScriptIoError>>;
}

type Variables = Readonly<Record<string, string | undefined>>;
type Verdict = 'pass' | 'missing' | 'unreadable';

interface Checked {
  readonly number: number;
  readonly verdict: Verdict;
  readonly line: string;
}

interface Variable {
  readonly name: string;
  readonly pattern: RegExp | undefined;
}

const SHARED_VARIABLES: readonly Variable[] = Object.freeze([
  Object.freeze({ name: 'GITHUB_REPOSITORY', pattern: REPOSITORY_PATTERN }),
  Object.freeze({ name: 'GITHUB_TOKEN', pattern: undefined }),
]);

const QUEUE_VARIABLES: readonly Variable[] = Object.freeze([
  ...SHARED_VARIABLES,
  Object.freeze({ name: 'QUEUE_BASE_SHA', pattern: SHA_PATTERN }),
  Object.freeze({ name: 'QUEUE_HEAD_SHA', pattern: SHA_PATTERN }),
]);

const PULL_VARIABLES: readonly Variable[] = Object.freeze([
  ...SHARED_VARIABLES,
  Object.freeze({ name: PR_NUMBER_VARIABLE, pattern: PR_NUMBER_PATTERN }),
]);

function pullNumberOf(env: Variables): string | undefined {
  const value = env[PR_NUMBER_VARIABLE];
  return value === undefined || value === '' ? undefined : value;
}

export function prNumberOf(subject: string): number | undefined {
  const found = SUFFIX_NUMBER_PATTERN.exec(subject) ?? MERGE_NUMBER_PATTERN.exec(subject);
  return found?.[1] === undefined ? undefined : Number(found[1]);
}

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function variableProblems(env: Variables): readonly string[] {
  const problems: string[] = [];
  const variables = pullNumberOf(env) === undefined ? QUEUE_VARIABLES : PULL_VARIABLES;
  for (const { name, pattern } of variables) {
    const value = env[name];
    const valid = value !== undefined && value !== '' && (pattern?.test(value) ?? true);
    if (!valid) problems.push(`${LINE_PREFIX} ${name} is missing or malformed`);
  }
  return problems;
}

function environmentOf(env: Variables): QueueEnvironment {
  return {
    repository: env['GITHUB_REPOSITORY'] ?? '',
    token: env['GITHUB_TOKEN'] ?? '',
    baseSha: env['QUEUE_BASE_SHA'] ?? '',
    headSha: env['QUEUE_HEAD_SHA'] ?? '',
  };
}

const lookup = (
  sources: QueueSources,
  env: QueueEnvironment,
  path: string,
): Op<unknown, ScriptIoError> =>
  op<{ errors: ScriptIoError }>('queue-verdict-lookup')(async (ctx) => {
    const result = await sources.getJson(GITHUB_API_ORIGIN, path, env.token);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : panic(causeOf(result));
  });

async function fetchJson(
  sources: QueueSources,
  env: QueueEnvironment,
  path: string,
): Promise<Result<unknown, ScriptIoError>> {
  return await run(lookup(sources, env, path));
}

function unreadable(number: number, cause: string): Checked {
  return {
    number,
    verdict: 'unreadable',
    line: `${LINE_PREFIX} PR #${String(number)} cannot be read: ${cause}`,
  };
}

function verdictState(statuses: readonly unknown[]): string | undefined {
  const entry = statuses.find((status) => fieldOf(status, 'context') === VERDICT_CONTEXT);
  if (entry === undefined) return STATE_NONE;
  const state = fieldOf(entry, 'state');
  return typeof state === 'string' ? state : undefined;
}

function judged(number: number, head: string, statuses: readonly unknown[]): Checked {
  const short = head.slice(0, SHORT_SHA_LENGTH);
  const label = `PR #${String(number)} (head ${short})`;
  const state = verdictState(statuses);
  if (state === undefined) return unreadable(number, `the ${VERDICT_CONTEXT} state is not text`);
  if (state === STATE_SUCCESS) {
    return {
      number,
      verdict: 'pass',
      line: `${LINE_PREFIX} ${label} has a successful ${VERDICT_CONTEXT} status.`,
    };
  }
  return {
    number,
    verdict: 'missing',
    line: `${LINE_PREFIX} ${label} has no successful ${VERDICT_CONTEXT} status (found: ${state}). ${REVIEWER_FIX}`,
  };
}

async function headOf(
  sources: QueueSources,
  env: QueueEnvironment,
  number: number,
): Promise<Result<string, ScriptIoError>> {
  const pull = await fetchJson(sources, env, `/repos/${env.repository}/pulls/${String(number)}`);
  if (pull.kind !== 'ok') return pull;
  const sha = fieldOf(fieldOf(pull.value, 'head'), 'sha');
  return typeof sha === 'string' && SHA_PATTERN.test(sha)
    ? ok(sha)
    : err(new ScriptIoError({ message: 'the pull request answer has no valid head sha' }));
}

async function check(
  sources: QueueSources,
  env: QueueEnvironment,
  number: number,
): Promise<Checked> {
  const head = await headOf(sources, env, number);
  if (head.kind === 'failure') return unreadable(number, head.error.message);
  if (head.kind !== 'ok') return panic(causeOf(head));
  const path = `/repos/${env.repository}/commits/${head.value}/statuses?per_page=${String(STATUS_PAGE_SIZE)}`;
  const statuses = await fetchJson(sources, env, path);
  if (statuses.kind === 'failure') return unreadable(number, statuses.error.message);
  if (statuses.kind !== 'ok') return panic(causeOf(statuses));
  return Array.isArray(statuses.value)
    ? judged(number, head.value, statuses.value)
    : unreadable(number, 'the statuses answer is not a list');
}

function numbersOf(subjects: readonly string[]): {
  readonly numbers: readonly number[];
  readonly problems: readonly string[];
} {
  const numbers = new Set<number>();
  const problems: string[] = [];
  for (const subject of subjects) {
    const number = prNumberOf(subject);
    if (number === undefined) {
      problems.push(`${LINE_PREFIX} the queue commit "${subject}" has no pull request number`);
    } else {
      numbers.add(number);
    }
  }
  return { numbers: [...numbers], problems };
}

function reported(checked: readonly Checked[]): {
  readonly code: number;
  readonly lines: readonly string[];
} {
  const sorted = [...checked].toSorted((left, right) => left.number - right.number);
  const failing = sorted.filter((entry) => entry.verdict !== 'pass');
  const shown = failing.length === 0 ? sorted : failing;
  const missing = failing.length > 0 ? EXIT_MISSING : EXIT_PASS;
  const code = failing.some((entry) => entry.verdict === 'unreadable') ? EXIT_UNREADABLE : missing;
  return { code, lines: shown.map((entry) => entry.line) };
}

function stop(report: (line: string) => void, lines: readonly string[]): number {
  for (const line of lines) report(line);
  return EXIT_UNREADABLE;
}

export async function main(
  env: Variables,
  sources: QueueSources,
  report: (line: string) => void,
): Promise<number> {
  const problems = variableProblems(env);
  if (problems.length > 0) return stop(report, problems);
  const pull = pullNumberOf(env);
  const { numbers, problems: unnumbered } =
    pull === undefined ? numbersOf(sources.subjects) : { numbers: [Number(pull)], problems: [] };
  if (unnumbered.length > 0) return stop(report, unnumbered);
  if (numbers.length === 0) {
    return stop(report, [`${LINE_PREFIX} the queue range holds no pull request commit`]);
  }
  const queue = environmentOf(env);
  const checked = await Promise.all(
    numbers.map(async (number) => await check(sources, queue, number)),
  );
  const { code, lines } = reported(checked);
  for (const line of lines) report(line);
  return code;
}

function shaOf(value: string | undefined): string | undefined {
  return value !== undefined && SHA_PATTERN.test(value) ? value : undefined;
}

export async function defaultSources(
  root: string,
  env: Variables,
): Promise<Result<QueueSources, GitError>> {
  const base = shaOf(env['QUEUE_BASE_SHA']);
  const head = shaOf(env['QUEUE_HEAD_SHA']);
  const log =
    base === undefined || head === undefined
      ? ok('')
      : await git(root, ['log', '--first-parent', '--format=%s', `${base}..${head}`]);
  if (log.kind !== 'ok') return log;
  const subjects = log.value.split('\n').filter((subject) => subject !== '');
  return ok({ subjects, getJson });
}
