import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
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
  /\.feature\.md$/,
  /^tools\/lint-fixtures\//,
];

export function isFrozenPath(filePath: string): boolean {
  return FROZEN_PATTERNS.some((pattern) => pattern.test(filePath));
}

const GIT_OUTPUT_LIMIT = 64 * 1024 * 1024;

/** The base branch the local check compares with, the one the runbooks name. */
export const DEFAULT_BASE_REF = 'origin/main';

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

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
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
    throw new Error(`git cannot tell whether ${ancestor} is in the history of ${descendant}`);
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

function untrackedPaths(cwd: string): readonly string[] {
  const output = git(cwd, ['ls-files', '-z', '--others', '--exclude-standard']);
  return output.split('\0').filter((file) => file !== '');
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
    throw new Error(`git ls-tree gave no single entry for ${file} in ${commit}`);
  }
  return { mode, type, id };
}

export function sameEntry(left: TreeEntry | undefined, right: TreeEntry | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return left.mode === right.mode && left.type === right.type && left.id === right.id;
}

/** The commits that decide whether a change came from the base branch `base`, for the RED commit `red`. */
export function historyOf(cwd: string, red: string, base: string): History {
  const mergedBase = mergeBase(cwd, base, 'HEAD');
  return { red, redFork: mergeBase(cwd, red, mergedBase), mergedBase };
}

/**
 * The only exemption: the RED side never touched the path, the base branch changed it after RED left
 * it, and the head keeps the base branch's entry (owner decision Q89.2: whole entries).
 */
export function isInheritedFromBase(cwd: string, file: string, history: History): boolean {
  const atFork = entryOf(cwd, history.redFork, file);
  const atBase = entryOf(cwd, history.mergedBase, file);
  return (
    sameEntry(entryOf(cwd, history.red, file), atFork) &&
    !sameEntry(atFork, atBase) &&
    sameEntry(entryOf(cwd, 'HEAD', file), atBase)
  );
}

export function listChangedPaths(options: {
  readonly cwd: string;
  readonly sha: string;
  readonly committed: boolean;
}): readonly string[] {
  const { cwd, sha, committed } = options;
  const changed = changedPaths(cwd, committed ? [sha, 'HEAD'] : [sha]);
  const untracked = committed ? [] : untrackedPaths(cwd);
  return [...new Set([...changed, ...untracked])].sort();
}

function walk(root: string, dir: string, out: string[]): void {
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      walk(root, relative, out);
    } else if (entry.name.endsWith('.feature.md')) {
      out.push(relative);
    }
  }
}

export function hashFeatureFiles(cwd: string): Readonly<Record<string, string>> {
  const base = path.join(cwd, 'ai-plans', 'bdd');
  if (!existsSync(base)) {
    return {};
  }
  const found: string[] = [];
  walk(base, '', found);
  const result: Record<string, string> = {};
  for (const relative of found.sort()) {
    const hash = createHash('sha256')
      .update(readFileSync(path.join(base, relative)))
      .digest('hex');
    result[`ai-plans/bdd/${relative}`] = hash;
  }
  return result;
}

export function compareManifest(
  recorded: Readonly<Record<string, string>>,
  current: Readonly<Record<string, string>>,
): readonly string[] {
  const keys = new Set([...Object.keys(recorded), ...Object.keys(current)]);
  return [...keys].filter((key) => recorded[key] !== current[key]).sort();
}

function inheritedHistory(cwd: string, red: string): History | undefined {
  if (!knowsCommit(cwd, DEFAULT_BASE_REF)) return undefined;
  if (!isAncestor(cwd, red, 'HEAD') || isAncestor(cwd, red, DEFAULT_BASE_REF)) return undefined;
  return historyOf(cwd, red, DEFAULT_BASE_REF);
}

/** True when the disk holds exactly what the base entry holds, as git would store it; no file for no entry. */
function diskHoldsBase(root: string, file: string, atBase: TreeEntry | undefined): boolean {
  const stat = lstatSync(path.join(root, file), { throwIfNoEntry: false });
  if (atBase === undefined) return stat === undefined;
  if (stat === undefined || !stat.isFile()) return false;
  return git(root, ['hash-object', `--path=${file}`, '--', file]).trim() === atBase.id;
}

interface Findings {
  readonly fromGit: readonly string[];
  readonly fromManifest: readonly string[];
}

/** The findings that remain once what the base branch brought in, and left as it is, is set aside. */
function remainingFindings(
  root: string,
  red: string,
  committed: boolean,
  found: Findings,
): readonly string[] {
  const history =
    found.fromGit.length + found.fromManifest.length === 0
      ? undefined
      : inheritedHistory(root, red);
  if (history === undefined) return [...found.fromGit, ...found.fromManifest];
  const dirty = new Set(
    committed ? [] : [...changedPaths(root, ['HEAD']), ...untrackedPaths(root)],
  );
  const keptFromGit = found.fromGit.filter(
    (file) => dirty.has(file) || !isInheritedFromBase(root, file, history),
  );
  const keptFromManifest = found.fromManifest.filter(
    (file) =>
      !isInheritedFromBase(root, file, history) ||
      !diskHoldsBase(root, file, entryOf(root, history.mergedBase, file)),
  );
  return [...keptFromGit, ...keptFromManifest];
}

const USAGE = 'usage: check-tests-frozen <red-sha> [--committed] [--record]';

function parseManifest(file: string): Readonly<Record<string, string>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const files =
    typeof parsed === 'object' && parsed !== null && 'files' in parsed ? parsed.files : undefined;
  const result: Record<string, string> = {};
  if (typeof files === 'object' && files !== null) {
    for (const [key, value] of Object.entries(files)) {
      if (typeof value === 'string') {
        result[key] = value;
      }
    }
  }
  return result;
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return Promise.resolve(run(args, cwd));
}

interface Inspection {
  readonly root: string;
  readonly full: string;
  readonly committed: boolean;
  readonly manifestPath: string;
  readonly current: Readonly<Record<string, string>>;
}

/** The frozen paths that changed and are not set aside; `undefined` (after a message) when the base cannot be compared. */
function violationsOf(inspection: Inspection): ReadonlySet<string> | undefined {
  const { root, full, committed, manifestPath, current } = inspection;
  const fromGit = listChangedPaths({ cwd: root, sha: full, committed }).filter(isFrozenPath);
  let fromManifest: readonly string[] = [];
  if (existsSync(manifestPath)) {
    fromManifest = compareManifest(parseManifest(manifestPath), current);
  } else {
    console.warn(
      `warning: no BDD manifest for ${full.slice(0, 7)}; git-ignored feature files not checked`,
    );
  }
  try {
    return new Set(remainingFindings(root, full, committed, { fromGit, fromManifest }));
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
    console.error(`cannot compare with ${DEFAULT_BASE_REF}: ${reason}`);
    return undefined;
  }
}

function run(args: readonly string[], cwd: string): number {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const positional = args.filter((arg) => !arg.startsWith('--'));
  const committed = flags.includes('--committed');
  const record = flags.includes('--record');
  const sha = positional[0];
  if (sha === undefined || flags.some((flag) => flag !== '--committed' && flag !== '--record')) {
    console.error(USAGE);
    return 2;
  }
  try {
    git(cwd, ['rev-parse', '--is-inside-work-tree']);
  } catch {
    console.error('not a git repository');
    return 2;
  }
  let full: string;
  try {
    full = git(cwd, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]).trim();
  } catch {
    console.error(`unknown commit ${sha}`);
    return 2;
  }
  const short = full.slice(0, 7);
  const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
  const manifestPath = path.join(root, 'ai-plans', '.frozen', `${full}.json`);
  const current = hashFeatureFiles(root);

  if (record) {
    mkdirSync(path.dirname(manifestPath), { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify({ sha: full, files: current }, null, 2)}\n`);
    console.log(`recorded ${String(Object.keys(current).length)} feature files`);
    return 0;
  }

  const violations = violationsOf({ root, full, committed, manifestPath, current });
  if (violations === undefined) return 2;
  if (violations.size > 0) {
    console.error(`frozen paths changed since ${short}:`);
    for (const file of [...violations].sort()) {
      console.error(file);
    }
    return 1;
  }
  console.log(`frozen paths unchanged since ${short}`);
  return 0;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
