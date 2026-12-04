// The `frozen-tests` check of a pull request (AGENTS.md section 3): no frozen path may differ from the
// RED commit that RED review recorded as `RED-SHA:` in the pull request body. The workflow runs the
// copy of this file and of check-tests-frozen.ts from the base branch, so it imports nothing else
// than `node:` modules.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argv } from 'node:process';
import { isFrozenPath } from './check-tests-frozen.ts';

/** The baseline line of a pull request body; every occurrence counts. */
export const RED_SHA_LINE: RegExp = /^RED-SHA:[ \t]*([0-9a-f]{7,40})[ \t]*\r?$/gimu;
export const ENV_BODY = 'PR_BODY';
export const ENV_DRAFT = 'PR_DRAFT';
export const ENV_BASE = 'BASE_SHA';

const EXIT_PASS = 0;
const EXIT_VIOLATION = 1;
const EXIT_ERROR = 2;
const SHORT_SHA_LENGTH = 7;
const GIT_OUTPUT_LIMIT = 64 * 1024 * 1024;
export const MERGE_TEMP_PREFIX = 'pr-frozen-';
export const REGULAR_FILE_TYPE = 'blob';
const DRAFT_NOTICE = 'draft pull request without RED-SHA: frozen paths are not locked yet';
const NOT_NEEDED_NOTICE = 'no frozen path changed; no RED-SHA needed';
const NEEDS_BASELINE =
  'a ready pull request that changes frozen paths needs a RED-SHA line from RED review';

type Environment = Readonly<Record<string, string | undefined>>;

/** A path as one commit's tree holds it. */
interface TreeEntry {
  readonly mode: string;
  readonly type: string;
  readonly id: string;
}

/** The commits that decide whether a change came from the base branch. */
interface History {
  /** The RED commit of the pull request. */
  readonly red: string;
  /** Where the RED commit left the base branch. */
  readonly redFork: string;
  /** The newest base branch commit that the pull request head holds. */
  readonly mergedBase: string;
}

interface Refusal {
  readonly code: number;
  readonly message: string;
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: GIT_OUTPUT_LIMIT,
  });
}

function knowsCommit(cwd: string, sha: string): boolean {
  const args = ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`];
  return spawnSync('git', args, { cwd, stdio: 'ignore' }).status === 0;
}

/** Git answers with 0 or 1; any other status is a failure, never a "no". */
function isAncestor(cwd: string, ancestor: string, descendant: string): boolean {
  const args = ['merge-base', '--is-ancestor', ancestor, descendant];
  const { status } = spawnSync('git', args, { cwd, stdio: 'ignore' });
  if (status !== 0 && status !== 1) {
    throw new Error(`git cannot tell whether ${ancestor} is in the history of ${descendant}`);
  }
  return status === 0;
}

function mergeBase(cwd: string, left: string, right: string): string {
  return git(cwd, ['merge-base', left, right]).trim();
}

/** The changed paths exactly as stored: NUL-delimited output is never quoted or escaped. */
function changedPaths(cwd: string, revisions: readonly string[]): readonly string[] {
  const output = git(cwd, ['diff', '-z', '--name-only', '--no-renames', ...revisions, '--']);
  return output.split('\0').filter((file) => file !== '');
}

/** The whole tree entry of a path in a commit; `undefined` when the commit does not hold the path. */
function entryOf(cwd: string, commit: string, file: string): TreeEntry | undefined {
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

function sameEntry(left: TreeEntry | undefined, right: TreeEntry | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return left.mode === right.mode && left.type === right.type && left.id === right.id;
}

function inheritedUnchanged(cwd: string, file: string, history: History): boolean {
  const atFork = entryOf(cwd, history.redFork, file);
  const atBase = entryOf(cwd, history.mergedBase, file);
  return (
    sameEntry(entryOf(cwd, history.red, file), atFork) &&
    !sameEntry(atFork, atBase) &&
    sameEntry(entryOf(cwd, 'HEAD', file), atBase)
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
  const folder = mkdtempSync(join(tmpdir(), MERGE_TEMP_PREFIX));
  try {
    const paths = [join(folder, 'ours'), join(folder, 'base'), join(folder, 'theirs')];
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

function isCleanMergeOfBase(cwd: string, file: string, history: History): boolean {
  const red = entryOf(cwd, history.red, file);
  const fork = entryOf(cwd, history.redFork, file);
  const base = entryOf(cwd, history.mergedBase, file);
  const head = entryOf(cwd, 'HEAD', file);
  if (!isRegularFile(red) || !isRegularFile(fork) || !isRegularFile(base) || !isRegularFile(head)) {
    return false;
  }
  const sameMode = [fork, base, head].every((entry) => entry.mode === red.mode);
  if (!sameMode || sameEntry(red, fork) || sameEntry(fork, base)) return false;
  const merged = cleanMerge(cwd, red.id, fork.id, base.id);
  return merged !== undefined && hashOf(cwd, merged) === head.id;
}

function isInheritedFromBase(cwd: string, file: string, history: History): boolean {
  return inheritedUnchanged(cwd, file, history) || isCleanMergeOfBase(cwd, file, history);
}

/** The one recorded baseline, lower-cased; two different lines are an error. */
function readBaseline(body: string): string | undefined {
  const shas = new Set(
    Array.from(body.matchAll(RED_SHA_LINE), (match) => String(match[1]).toLowerCase()),
  );
  if (shas.size > 1) {
    throw new Error(
      `the pull request body holds different RED-SHA lines (${[...shas].join(', ')}); RED review keeps one`,
    );
  }
  const [sha] = shas;
  return sha;
}

function report(heading: string, files: readonly string[]): number {
  console.log(heading);
  for (const file of [...files].sort()) {
    console.log(file);
  }
  return EXIT_VIOLATION;
}

function pass(notice: string): number {
  console.log(notice);
  return EXIT_PASS;
}

function checkWithoutBaseline(cwd: string, baseSha: string, isDraft: boolean): number {
  if (isDraft) return pass(DRAFT_NOTICE);
  const prFrozen = changedPaths(cwd, [`${baseSha}...HEAD`]).filter(isFrozenPath);
  return prFrozen.length === 0 ? pass(NOT_NEEDED_NOTICE) : report(NEEDS_BASELINE, prFrozen);
}

/** Why the recorded commit cannot be the baseline of this pull request, if it cannot. */
function verifyBaseline(cwd: string, redSha: string, baseSha: string): Refusal | undefined {
  if (!knowsCommit(cwd, redSha)) {
    return { code: EXIT_ERROR, message: `unknown commit ${redSha}` };
  }
  if (!isAncestor(cwd, redSha, 'HEAD')) {
    const message = `RED-SHA ${redSha} is not in the history of the pull request head`;
    return { code: EXIT_VIOLATION, message };
  }
  // The base branch only receives squash merges, so a RED commit of this pull request is never in it.
  if (isAncestor(cwd, redSha, baseSha)) {
    const message = `RED-SHA ${redSha} is in the history of the base branch; it must name the RED commit of this pull request`;
    return { code: EXIT_VIOLATION, message };
  }
  return undefined;
}

function checkAgainstBaseline(cwd: string, redSha: string, baseSha: string): number {
  const refusal = verifyBaseline(cwd, redSha, baseSha);
  if (refusal !== undefined) {
    console.log(refusal.message);
    return refusal.code;
  }
  const mergedBase = mergeBase(cwd, baseSha, 'HEAD');
  const history = { red: redSha, redFork: mergeBase(cwd, redSha, mergedBase), mergedBase };
  const violations = changedPaths(cwd, [redSha, 'HEAD'])
    .filter(isFrozenPath)
    .filter((file) => !isInheritedFromBase(cwd, file, history));
  const short = redSha.slice(0, SHORT_SHA_LENGTH);
  return violations.length === 0
    ? pass(`frozen paths unchanged since ${short}`)
    : report(`frozen paths changed since ${short}:`, violations);
}

function gate(env: Environment, cwd: string): number {
  const baseSha = env[ENV_BASE];
  if (baseSha === undefined || baseSha === '') {
    console.error(`${ENV_BASE} is missing; usage: set ${ENV_BODY}, ${ENV_DRAFT} and ${ENV_BASE}`);
    return EXIT_ERROR;
  }
  const redSha = readBaseline(env[ENV_BODY] ?? '');
  return redSha === undefined
    ? checkWithoutBaseline(cwd, baseSha, env[ENV_DRAFT] === 'true')
    : checkAgainstBaseline(cwd, redSha, baseSha);
}

/** Exit code 0 passes, 1 is a violation, 2 means the gate could not decide. */
export function main(env: Environment, cwd: string): Promise<number> {
  try {
    return Promise.resolve(gate(env, cwd));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return Promise.resolve(EXIT_ERROR);
  }
}

// The real path: through a linked folder a plain comparison would skip the gate and exit 0.
if (argv[1] !== undefined && realpathSync(argv[1]) === import.meta.filename) {
  process.exitCode = await main(process.env, process.cwd());
}
