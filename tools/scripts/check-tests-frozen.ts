import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { argv } from 'node:process';

/**
 * Path patterns (POSIX separators) that are frozen once the RED commit exists. The package folder
 * `packages/test/` holds `@better-effect/test` and is not a test folder, so its source stays
 * writable; a `test/` folder inside it is frozen (owner decision Q49).
 */
export const FROZEN_PATTERNS: readonly RegExp[] = [
  /(^|\/)(fixtures|fixture|__snapshots__)\//,
  /(^|\/)(?<!^packages\/)test\//,
  /\.spec\.ts$/,
  /^tools\/lint-fixtures\//,
];

export const LEGACY_FEATURE_FILES: RegExp = /^ai-plans\/bdd\/.+\.feature\.md$/u;

export const DEFAULT_BASE_REF = 'origin/main';
export const MERGE_TEMP_PREFIX = 'pr-frozen-';
export const REGULAR_FILE_TYPE = 'blob';

const GIT_OUTPUT_LIMIT = 64 * 1024 * 1024;
const USAGE = 'usage: check-tests-frozen <red-sha> [--committed]';
const SHORT_SHA_LENGTH = 7;
const REGULAR_FILE = '100644';
const EXECUTABLE_FILE = '100755';
const SYMLINK = '120000';

export class GitHistoryError extends Error {
  override readonly name = 'GitHistoryError';
}

export function isFrozenPath(filePath: string): boolean {
  if (LEGACY_FEATURE_FILES.test(filePath)) {
    return false;
  }
  return FROZEN_PATTERNS.some((pattern) => pattern.test(filePath));
}

function git(cwd: string, args: readonly string[], input?: string): string {
  return execFileSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: GIT_OUTPUT_LIMIT,
  });
}

export function knowsCommit(cwd: string, sha: string): boolean {
  const args = ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`];
  return spawnSync('git', args, { cwd, stdio: 'ignore' }).status === 0;
}

/** Git answers with 0 or 1; any other status is a failure, never a "no". */
export function isAncestor(cwd: string, ancestor: string, descendant: string): boolean {
  const args = ['merge-base', '--is-ancestor', ancestor, descendant];
  const { status } = spawnSync('git', args, { cwd, stdio: 'ignore' });
  if (status !== 0 && status !== 1) {
    throw new GitHistoryError(
      `git cannot tell whether ${ancestor} is in the history of ${descendant}`,
    );
  }
  return status === 0;
}

export function mergeBase(cwd: string, left: string, right: string): string {
  return git(cwd, ['merge-base', left, right]).trim();
}

/** The changed paths exactly as stored: NUL-delimited output is never quoted or escaped. */
export function changedPaths(cwd: string, revisions: readonly string[]): readonly string[] {
  const output = git(cwd, ['diff', '-z', '--name-only', '--no-renames', ...revisions, '--']);
  return output.split('\0').filter((file) => file !== '');
}

/** A path as one commit's tree holds it. */
export interface TreeEntry {
  readonly mode: string;
  readonly type: string;
  readonly id: string;
}

/** The commits that decide whether a change came from the base branch. */
export interface History {
  /** The RED commit of the pull request. */
  readonly red: string;
  /** Where the RED commit left the base branch. */
  readonly redFork: string;
  /** The newest base branch commit that the pull request head holds. */
  readonly mergedBase: string;
}

/** The whole tree entry of a path in a commit; `undefined` when the commit does not hold the path. */
export function entryOf(cwd: string, commit: string, file: string): TreeEntry | undefined {
  const args = ['--literal-pathspecs', 'ls-tree', '-z', '--full-tree', commit, '--', file];
  const output = git(cwd, args);
  if (output === '') return undefined;
  const [record = '', ...rest] = output.split('\0').filter((part) => part !== '');
  const tab = record.indexOf('\t');
  const [mode, type, id] = record.slice(0, tab).split(' ');
  const isOneEntry = rest.length === 0 && record.slice(tab + 1) === file;
  if (!isOneEntry || mode === undefined || type === undefined || id === undefined) {
    throw new GitHistoryError(`git ls-tree gave no single entry for ${file} in ${commit}`);
  }
  return { mode, type, id };
}

export function sameEntry(left: TreeEntry | undefined, right: TreeEntry | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return left.mode === right.mode && left.type === right.type && left.id === right.id;
}

export function historyOf(cwd: string, red: string, base: string): History {
  const mergedBase = mergeBase(cwd, base, 'HEAD');
  return { red, redFork: mergeBase(cwd, red, mergedBase), mergedBase };
}

export function isInheritedFromBase(cwd: string, file: string, history: History): boolean {
  const headEntry = entryOf(cwd, 'HEAD', file);
  return (
    keepsBaseEntry(cwd, file, history, headEntry) ||
    isCleanMergeOfBase(cwd, file, history, headEntry)
  );
}

class NotImplementedError extends Error {
  override readonly name = 'NotImplementedError';
}

export interface DiffRecord {
  readonly status: string;
  readonly sourceMode: string;
  readonly targetMode: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly paths: readonly string[];
}

export interface Endpoint {
  readonly path: string;
  readonly key: string;
}

export interface DiffEndpoints {
  readonly listed: readonly string[];
  readonly removed: readonly Endpoint[];
  readonly added: readonly Endpoint[];
}

export function parseRawDiff(output: string): readonly DiffRecord[] {
  throw new NotImplementedError(`not implemented: ${String(output.length)}`);
}

export function readDiffEndpoints(cwd: string, revisions: readonly string[]): DiffEndpoints {
  throw new NotImplementedError(`not implemented: ${cwd} ${revisions.join(' ')}`);
}

export function unpairedPaths(
  removed: readonly Endpoint[],
  added: readonly Endpoint[],
): readonly string[] {
  throw new NotImplementedError(
    `not implemented: ${String(removed.length)} ${String(added.length)}`,
  );
}

export function filterEndpoints(
  endpoints: DiffEndpoints,
  keep: (file: string) => boolean,
): DiffEndpoints {
  throw new NotImplementedError(
    `not implemented: ${String(endpoints.listed.length)} ${String(keep.length)}`,
  );
}

export function frozenChanges(endpoints: DiffEndpoints): readonly string[] {
  throw new NotImplementedError(`not implemented: ${String(endpoints.listed.length)}`);
}

function keepsBaseEntry(
  cwd: string,
  file: string,
  history: History,
  headEntry: TreeEntry | undefined,
): boolean {
  const atFork = entryOf(cwd, history.redFork, file);
  const atBase = entryOf(cwd, history.mergedBase, file);
  return (
    sameEntry(entryOf(cwd, history.red, file), atFork) &&
    !sameEntry(atFork, atBase) &&
    sameEntry(headEntry, atBase)
  );
}

function isRegularFile(entry: TreeEntry | undefined): entry is TreeEntry {
  return entry !== undefined && entry.type === REGULAR_FILE_TYPE;
}

function blobBytes(cwd: string, id: string): Buffer {
  return execFileSync('git', ['cat-file', 'blob', id], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: GIT_OUTPUT_LIMIT,
  });
}

function cleanMerge(cwd: string, red: string, fork: string, base: string): Buffer | undefined {
  const folder = mkdtempSync(path.join(tmpdir(), MERGE_TEMP_PREFIX));
  try {
    const paths = ['ours', 'base', 'theirs'].map((name) => path.join(folder, name));
    [red, fork, base].forEach((id, index) => {
      writeFileSync(String(paths[index]), blobBytes(cwd, id));
    });
    const merged = spawnSync('git', ['merge-file', '-p', ...paths], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: GIT_OUTPUT_LIMIT,
    });
    return merged.status === 0 ? merged.stdout : undefined;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function hashOf(cwd: string, content: Buffer): string {
  return execFileSync('git', ['hash-object', '--stdin'], {
    cwd,
    input: content,
    encoding: 'utf8',
    maxBuffer: GIT_OUTPUT_LIMIT,
  }).trim();
}

function isCleanMergeOfBase(
  cwd: string,
  file: string,
  history: History,
  head: TreeEntry | undefined,
): boolean {
  const red = entryOf(cwd, history.red, file);
  const fork = entryOf(cwd, history.redFork, file);
  const base = entryOf(cwd, history.mergedBase, file);
  if (!isRegularFile(red) || !isRegularFile(fork) || !isRegularFile(base) || !isRegularFile(head)) {
    return false;
  }
  const sameMode = [fork, base, head].every((entry) => entry.mode === red.mode);
  if (!sameMode || sameEntry(red, fork) || sameEntry(fork, base)) return false;
  const merged = cleanMerge(cwd, red.id, fork.id, base.id);
  return merged !== undefined && hashOf(cwd, merged) === head.id;
}

function nulPaths(output: string): readonly string[] {
  return output.split('\0').filter((file) => file !== '');
}

function outstandingPaths(cwd: string): readonly string[] {
  const untracked = nulPaths(git(cwd, ['ls-files', '-z', '--others', '--exclude-standard']));
  return [...changedPaths(cwd, ['--cached']), ...changedPaths(cwd, []), ...untracked];
}

export function listChangedPaths(options: {
  readonly cwd: string;
  readonly sha: string;
  readonly committed: boolean;
}): readonly string[] {
  const { cwd, sha, committed } = options;
  const outstanding = committed ? [] : outstandingPaths(cwd);
  return [...new Set([...changedPaths(cwd, [sha, 'HEAD']), ...outstanding])].sort();
}

function worktreeEntry(cwd: string, file: string): TreeEntry | undefined {
  const absolute = path.join(cwd, file);
  let stats: ReturnType<typeof lstatSync>;
  try {
    stats = lstatSync(absolute);
  } catch {
    return undefined;
  }
  if (stats.isSymbolicLink()) {
    const id = git(cwd, ['hash-object', '--stdin'], readlinkSync(absolute)).trim();
    return { mode: SYMLINK, type: 'blob', id };
  }
  if (!stats.isFile()) return undefined;
  const mode = (stats.mode & 0o111) === 0 ? REGULAR_FILE : EXECUTABLE_FILE;
  const id = git(cwd, ['hash-object', `--path=${file}`, '--', file]).trim();
  return { mode, type: 'blob', id };
}

function exemption(cwd: string, red: string): History | undefined | 'incomparable' {
  if (!knowsCommit(cwd, DEFAULT_BASE_REF)) return undefined;
  if (isAncestor(cwd, red, DEFAULT_BASE_REF)) return undefined;
  try {
    return historyOf(cwd, red, DEFAULT_BASE_REF);
  } catch {
    return 'incomparable';
  }
}

function findings(
  cwd: string,
  sha: string,
  committed: boolean,
): readonly string[] | 'incomparable' {
  const history = exemption(cwd, sha);
  if (history === 'incomparable') return history;
  const changed = listChangedPaths({ cwd, sha, committed }).filter(isFrozenPath);
  if (history === undefined) return changed;
  const outstanding = new Set(committed ? [] : outstandingPaths(cwd));
  return changed.filter(
    (file) =>
      outstanding.has(file) ||
      !isInheritedFromBase(cwd, file, history) ||
      !(committed || holdsHeadEntry(cwd, file)),
  );
}

function holdsHeadEntry(cwd: string, file: string): boolean {
  return sameEntry(worktreeEntry(cwd, file), entryOf(cwd, 'HEAD', file));
}

interface Parsed {
  readonly sha: string;
  readonly committed: boolean;
}

function parseArgs(args: readonly string[]): Parsed | undefined {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const positional = args.filter((arg) => !arg.startsWith('--'));
  const sha = positional[0];
  if (sha === undefined || flags.some((flag) => flag !== '--committed')) return undefined;
  return { sha, committed: flags.includes('--committed') };
}

function resolveCommit(cwd: string, sha: string): string | undefined {
  try {
    git(cwd, ['rev-parse', '--is-inside-work-tree']);
  } catch {
    console.error('not a git repository');
    return undefined;
  }
  try {
    return git(cwd, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]).trim();
  } catch {
    console.error(`unknown commit ${sha}`);
    return undefined;
  }
}

function report(full: string, violations: readonly string[]): number {
  const short = full.slice(0, SHORT_SHA_LENGTH);
  if (violations.length > 0) {
    console.error(`frozen paths changed since ${short}:`);
    for (const file of violations) console.error(file);
    return 1;
  }
  console.log(`frozen paths unchanged since ${short}`);
  return 0;
}

function run(args: readonly string[], cwd: string): number {
  const parsed = parseArgs(args);
  if (parsed === undefined) {
    console.error(USAGE);
    return 2;
  }
  const full = resolveCommit(cwd, parsed.sha);
  if (full === undefined) return 2;
  const outcome = findings(cwd, full, parsed.committed);
  if (outcome === 'incomparable') {
    console.error(`cannot compare with ${DEFAULT_BASE_REF}`);
    return 2;
  }
  return report(full, outcome);
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return Promise.resolve(run(args, cwd));
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
