import { execFileSync } from 'node:child_process';
import { argv, cwd, env } from 'node:process';

/** A committed API report of a package. */
export const REPORT_FILE = /^packages\/[^/]+\/etc\/[^/]+\.api\.md$/;

/** A changeset file: a Markdown file directly in `.changeset`, other than its README. */
export const CHANGESET_FILE = /^\.changeset\/(?!README\.md$)[^/]+\.md$/;

export const DEFAULT_CHANGESET_BASE = 'origin/main';

/** Environment variable that names another base. */
export const BASE_VARIABLE = 'API_CHANGESET_BASE';

/** Said when the merge base holds no report: the pull request that adds the first ones. */
export const NO_BASE_REPORTS_NOTICE = 'no API report on the base yet: nothing to compare';

const ADDED_STATUS = 'A';
const MOVED_STATUSES: readonly string[] = ['R', 'C'];
const MAX_GIT_OUTPUT = 1 << 28;
const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

export interface ChangesetInput {
  /** Report paths the merge base holds. */
  readonly reportsOnBase: readonly string[];
  /** Every path the pull request touches. */
  readonly changed: readonly string[];
  /** The paths that are new files. */
  readonly added: readonly string[];
}

export interface ChangesetVerdict {
  readonly ok: boolean;
  readonly message: string;
  readonly notice?: string;
}

/** Raised when the base cannot be compared with; the command exits 2. */
export class ChangesetUsageError extends Error {}

/** Judges one pull request from the paths it touches. */
export function changesetVerdict(input: ChangesetInput): ChangesetVerdict {
  if (input.reportsOnBase.length === 0) {
    return { ok: true, message: NO_BASE_REPORTS_NOTICE, notice: NO_BASE_REPORTS_NOTICE };
  }
  const reports = input.changed.filter((file) => REPORT_FILE.test(file));
  if (reports.length === 0) {
    return { ok: true, message: 'no API report changed' };
  }
  if (input.added.some((file) => CHANGESET_FILE.test(file))) {
    return { ok: true, message: 'the API report changed and a new changeset describes it' };
  }
  return {
    ok: false,
    message: `the API report changed without a changeset: ${reports.join(', ')}. Add a new .changeset/<name>.md that describes the change (Q93.1, DL-173)`,
  };
}

function git(root: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: MAX_GIT_OUTPUT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function nulSeparated(text: string): readonly string[] {
  return text.split('\0').filter((entry) => entry !== '');
}

function mergeBaseOf(root: string, base: string): string {
  try {
    git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${base}^{commit}`]);
    return git(root, ['merge-base', '--end-of-options', base, 'HEAD']).trim();
  } catch {
    throw new ChangesetUsageError(
      `base ${base} is not a commit here: fetch it, or set ${BASE_VARIABLE}`,
    );
  }
}

interface Records {
  readonly changed: readonly string[];
  readonly added: readonly string[];
}

function parseNameStatus(text: string): Records {
  const tokens = nulSeparated(text);
  const changed: string[] = [];
  const added: string[] = [];
  for (let index = 0; index < tokens.length;) {
    const status = tokens[index] ?? '';
    const paths = MOVED_STATUSES.includes(status.slice(0, 1))
      ? tokens.slice(index + 1, index + 3)
      : tokens.slice(index + 1, index + 2);
    changed.push(...paths);
    if (status === ADDED_STATUS) {
      added.push(...paths);
    }
    index += 1 + paths.length;
  }
  return { changed, added };
}

/** Reads, from git, what the working tree changes against the merge base with `base`. */
export function gitChangeset(root: string, base: string): ChangesetInput {
  const mergeBase = mergeBaseOf(root, base);
  const records = parseNameStatus(
    git(root, ['diff', '--name-status', '-z', '--find-renames', mergeBase, '--']),
  );
  const untracked = nulSeparated(
    git(root, ['ls-files', '-z', '--others', '--exclude-standard', '--', '.changeset', 'packages']),
  );
  const reportsOnBase = nulSeparated(
    git(root, ['ls-tree', '-r', '--name-only', '-z', mergeBase, '--', 'packages']),
  ).filter((file) => REPORT_FILE.test(file));
  return {
    reportsOnBase,
    changed: [...records.changed, ...untracked],
    added: [...records.added, ...untracked],
  };
}

/** Runs the command with an environment; returns the exit code. */
export function main(environment: Readonly<Record<string, string | undefined>>): number {
  const base = environment[BASE_VARIABLE] ?? DEFAULT_CHANGESET_BASE;
  try {
    const verdict = changesetVerdict(gitChangeset(cwd(), base));
    if (!verdict.ok) {
      console.error(verdict.message);
      return EXIT_FAILED;
    }
    console.log(verdict.notice ?? verdict.message);
    return EXIT_OK;
  } catch (error) {
    if (error instanceof ChangesetUsageError) {
      console.error(error.message);
      return EXIT_USAGE;
    }
    throw error;
  }
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(env);
}
