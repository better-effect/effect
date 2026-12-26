import { causeOf, NamedError, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { git, mapIoError } from '@better-effect/tools-io';

export const MAIN_REF = 'origin/main';
const ATTRIBUTE = 'linguist-generated';
const PACKAGE_NAME_LINE = '^  "name": "';
export const PULL_REQUEST_SUBJECT: Readonly<RegExp> = Object.freeze(/\(#(\d+)\)\s*$/);

export class PlanBaseError extends NamedError('PlanBaseError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

function textOf(cwd: string, args: readonly string[]): Op<string, PlanBaseError> {
  return op<{ errors: PlanBaseError }>('text-of')(async (ctx) => {
    const answer = mapIoError(
      git(cwd, args),
      (error) => new PlanBaseError({ message: error.message, cause: error }),
    );
    if (answer.kind === 'ok') return Promise.resolve(answer.value.toString('utf8'));
    return answer.kind === 'failure' ? ctx.fail(answer.error) : panic(answer.defect);
  });
}

function succeeds(name: string, cwd: string, args: readonly string[]): Op<boolean> {
  return op(name)(async () => Promise.resolve(git(cwd, args).kind === 'ok'));
}

export function isInsideRepository(cwd: string): Op<boolean> {
  return succeeds('is-inside-repository', cwd, ['rev-parse', '--is-inside-work-tree']);
}

export function hasMain(cwd: string): Op<boolean> {
  return succeeds('has-main', cwd, ['rev-parse', '--verify', '--quiet', MAIN_REF]);
}

export function isCommit(cwd: string, sha: string): Op<boolean> {
  return succeeds('is-commit', cwd, ['cat-file', '-e', `${sha}^{commit}`]);
}

export function isOnMain(cwd: string, sha: string): Op<boolean> {
  return succeeds('is-on-main', cwd, ['merge-base', '--is-ancestor', sha, MAIN_REF]);
}

export function changedPaths(cwd: string, sha: string): Op<readonly string[], PlanBaseError> {
  return op<{ errors: PlanBaseError }>('changed-paths')(async (ctx) => {
    const listed = await ctx.use(
      textOf(cwd, ['diff', '--name-only', '--no-renames', sha, MAIN_REF]),
    );
    return Promise.resolve(
      listed
        .split('\n')
        .filter((line) => line.length > 0)
        .toSorted(),
    );
  });
}

function linesOrNone(cwd: string, args: readonly string[]): readonly string[] {
  const answer = git(cwd, args);
  return answer.kind === 'ok' ? answer.value.toString('utf8').split('\n') : [];
}

export function trackedOnMain(cwd: string): ReadonlySet<string> {
  const names = linesOrNone(cwd, ['ls-tree', '-r', '-z', '--name-only', MAIN_REF]);
  return new Set(
    names
      .join('\n')
      .split('\0')
      .filter((name) => name !== ''),
  );
}

export function generatedAmong(cwd: string, paths: readonly string[]): ReadonlySet<string> {
  if (paths.length === 0) return new Set();
  const args = ['check-attr', '-z', `--source=${MAIN_REF}`, ATTRIBUTE, '--', ...paths];
  const fields = linesOrNone(cwd, args).join('\n').split('\0');
  return new Set(fields.filter((_field, at) => at % 3 === 0 && fields[at + 2] === 'true'));
}

export function diffSince(cwd: string, sha: string, file: string): string {
  return linesOrNone(cwd, ['diff', '-U0', '--no-renames', sha, MAIN_REF, '--', file]).join('\n');
}

export function lineCountAt(cwd: string, sha: string, file: string): number {
  const lines = linesOrNone(cwd, ['show', `${sha}:${file}`]);
  return lines.at(-1) === '' ? lines.length - 1 : lines.length;
}

export function filesWithIds(
  cwd: string,
  ids: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  if (ids.length === 0) return new Map();
  const patterns = ids.flatMap((id) => ['-e', `[${id}]`]);
  const args = ['grep', '-o', '-F', '-z', ...patterns, MAIN_REF];
  const found = new Map<string, string[]>();
  for (const line of linesOrNone(cwd, args)) {
    const [name = '', id = ''] = line.split('\0');
    const file = name.slice(MAIN_REF.length + 1);
    const key = id.slice(1, -1);
    if (key === '' || !file.endsWith('.spec.ts')) continue;
    if (found.get(key)?.includes(file) === true) continue;
    found.set(key, [...(found.get(key) ?? []), file]);
  }
  return found;
}

export function textOnMain(cwd: string, file: string): string {
  return linesOrNone(cwd, ['show', `${MAIN_REF}:${file}`]).join('\n');
}

export function packageNamesOnMain(cwd: string): ReadonlySet<string> {
  const found = linesOrNone(cwd, ['grep', '-z', '-E', PACKAGE_NAME_LINE, MAIN_REF]);
  return new Set(
    found.flatMap((line) => {
      const [file = '', text = ''] = line.split('\0');
      return file.endsWith('package.json') ? (text.split('"')[3] ?? []) : [];
    }),
  );
}

export function changingPullRequest(
  cwd: string,
  sha: string,
  file: string,
): Op<number | undefined> {
  return op('changing-pull-request')(async (ctx) => {
    const subject = await ctx.use(
      settle(textOf(cwd, ['log', '-1', '--format=%s', `${sha}..${MAIN_REF}`, '--', file])),
    );
    if (subject.kind === 'failure') return undefined;
    if (subject.kind !== 'ok') return panic(causeOf(subject));
    const found = PULL_REQUEST_SUBJECT.exec(subject.value.trim());
    return Promise.resolve(found?.[1] === undefined ? undefined : Number(found[1]));
  });
}
