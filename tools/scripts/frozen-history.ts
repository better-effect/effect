import { err, NamedError, ok } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import {
  git,
  gitBlob,
  gitSucceeds,
  hashBytes,
  mergeFile,
  realPath,
  worktreeFile,
} from './airlocks/git.ts';
import type { GitError } from './airlocks/git.ts';
import { filterEndpoints, frozenChanges, frozenFiles } from './frozen-diff.ts';
import type { DiffEndpoints, DiffFailure } from './frozen-diff.ts';

export class FrozenGateError extends NamedError('FrozenGateError')<{ readonly message: string }> {}

export type GateFailure = DiffFailure | FrozenGateError;

export interface TreeEntry {
  readonly mode: string;
  readonly type: string;
  readonly id: string;
}

export interface History {
  readonly red: string;
  readonly redFork: string;
  readonly mergedBase: string;
}

export const REGULAR_FILE_TYPE = 'blob';

export const EXIT_ERROR = 2;

const REGULAR_FILE = '100644';
const EXECUTABLE_FILE = '100755';
const SYMLINK = '120000';

export const refuse = (message: string): Err<FrozenGateError> =>
  err(new FrozenGateError({ message }));

function messageOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

export function describeOutcome(outcome: Result<unknown, GateFailure>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return messageOf(outcome.defect);
    case 'aborted':
      return messageOf(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function runAsEntry(
  script: string | undefined,
  own: string,
  start: () => Promise<number>,
): Promise<number | undefined> {
  if (script === undefined) return undefined;
  const entry = await realPath(script);
  if (entry.kind !== 'ok') {
    console.error(describeOutcome(entry));
    return EXIT_ERROR;
  }
  return entry.value === own ? start() : undefined;
}

export async function knowsCommit(cwd: string, sha: string): Promise<Result<boolean, GitError>> {
  return gitSucceeds(cwd, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]);
}

export async function isAncestor(
  cwd: string,
  ancestor: string,
  descendant: string,
): Promise<Result<boolean, FrozenGateError | GitError>> {
  const answer = await gitSucceeds(cwd, ['merge-base', '--is-ancestor', ancestor, descendant]);
  return answer.kind === 'failure'
    ? refuse(`git cannot tell whether ${ancestor} is in the history of ${descendant}`)
    : answer;
}

export async function mergeBase(
  cwd: string,
  left: string,
  right: string,
): Promise<Result<string, GitError>> {
  const output = await git(cwd, ['merge-base', left, right]);
  return output.kind === 'ok' ? ok(output.value.trim()) : output;
}

export async function entryOf(
  cwd: string,
  commit: string,
  file: string,
): Promise<Result<TreeEntry | undefined, GateFailure>> {
  const args = ['--literal-pathspecs', 'ls-tree', '-z', '--full-tree', commit, '--', file];
  const output = await git(cwd, args);
  if (output.kind !== 'ok') return output;
  if (output.value === '') return ok(undefined);
  const [record = '', ...rest] = output.value.split('\0').filter((part) => part !== '');
  const tab = record.indexOf('\t');
  const [mode, type, id] = record.slice(0, tab).split(' ');
  const isOneEntry = rest.length === 0 && record.slice(tab + 1) === file;
  if (!isOneEntry || mode === undefined || type === undefined || id === undefined) {
    return refuse(`git ls-tree gave no single entry for ${file} in ${commit}`);
  }
  return ok({ mode, type, id });
}

export function sameEntry(left: TreeEntry | undefined, right: TreeEntry | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return left.mode === right.mode && left.type === right.type && left.id === right.id;
}

export async function historyOf(
  cwd: string,
  red: string,
  base: string,
): Promise<Result<History, GitError>> {
  const mergedBase = await mergeBase(cwd, base, 'HEAD');
  if (mergedBase.kind !== 'ok') return mergedBase;
  const redFork = await mergeBase(cwd, red, mergedBase.value);
  if (redFork.kind !== 'ok') return redFork;
  return ok({ red, redFork: redFork.value, mergedBase: mergedBase.value });
}

interface Versions {
  readonly red: TreeEntry | undefined;
  readonly fork: TreeEntry | undefined;
  readonly base: TreeEntry | undefined;
  readonly head: TreeEntry | undefined;
}

async function versionsOf(
  cwd: string,
  file: string,
  history: History,
): Promise<Result<Versions, GateFailure>> {
  const red = await entryOf(cwd, history.red, file);
  if (red.kind !== 'ok') return red;
  const fork = await entryOf(cwd, history.redFork, file);
  if (fork.kind !== 'ok') return fork;
  const base = await entryOf(cwd, history.mergedBase, file);
  if (base.kind !== 'ok') return base;
  const head = await entryOf(cwd, 'HEAD', file);
  if (head.kind !== 'ok') return head;
  return ok({ red: red.value, fork: fork.value, base: base.value, head: head.value });
}

function isRegularFile(entry: TreeEntry | undefined): entry is TreeEntry {
  return entry !== undefined && entry.type === REGULAR_FILE_TYPE;
}

function keepsBaseEntry({ red, fork, base, head }: Versions): boolean {
  return sameEntry(red, fork) && !sameEntry(fork, base) && sameEntry(head, base);
}

async function cleanMergeId(
  cwd: string,
  ids: { readonly red: string; readonly fork: string; readonly base: string },
): Promise<Result<string | undefined, GitError>> {
  const ours = await gitBlob(cwd, ids.red);
  if (ours.kind !== 'ok') return ours;
  const base = await gitBlob(cwd, ids.fork);
  if (base.kind !== 'ok') return base;
  const theirs = await gitBlob(cwd, ids.base);
  if (theirs.kind !== 'ok') return theirs;
  const merged = await mergeFile(cwd, { ours: ours.value, base: base.value, theirs: theirs.value });
  if (merged.kind !== 'ok' || merged.value === undefined)
    return merged.kind === 'ok' ? ok(undefined) : merged;
  return hashBytes(cwd, merged.value);
}

async function isCleanMergeOfBase(
  cwd: string,
  { red, fork, base, head }: Versions,
): Promise<Result<boolean, GitError>> {
  if (!isRegularFile(red) || !isRegularFile(fork) || !isRegularFile(base) || !isRegularFile(head)) {
    return ok(false);
  }
  const sameMode = [fork, base, head].every((entry) => entry.mode === red.mode);
  if (!sameMode || sameEntry(red, fork) || sameEntry(fork, base)) return ok(false);
  const merged = await cleanMergeId(cwd, { red: red.id, fork: fork.id, base: base.id });
  return merged.kind === 'ok' ? ok(merged.value === head.id) : merged;
}

export async function isInheritedFromBase(
  cwd: string,
  file: string,
  history: History,
): Promise<Result<boolean, GateFailure>> {
  const versions = await versionsOf(cwd, file, history);
  if (versions.kind !== 'ok') return versions;
  if (keepsBaseEntry(versions.value)) return ok(true);
  return isCleanMergeOfBase(cwd, versions.value);
}

export async function worktreeEntry(
  cwd: string,
  file: string,
): Promise<Result<TreeEntry | undefined, GitError>> {
  const found = await worktreeFile(cwd, file);
  if (found.kind !== 'ok') return found;
  const onDisk = found.value;
  if (onDisk === undefined) return ok(undefined);
  const symlink = onDisk.kind === 'symlink';
  const hashed = symlink
    ? await git(cwd, ['hash-object', '--stdin'], onDisk.target)
    : await git(cwd, ['hash-object', `--path=${file}`, '--', file]);
  if (hashed.kind !== 'ok') return hashed;
  const mode = symlink ? SYMLINK : onDisk.executable ? EXECUTABLE_FILE : REGULAR_FILE;
  return ok({ mode, type: REGULAR_FILE_TYPE, id: hashed.value.trim() });
}

export async function ownFrozenChanges(
  endpoints: DiffEndpoints,
  isInherited: (file: string) => Promise<Result<boolean, GateFailure>>,
): Promise<Result<readonly string[], GateFailure>> {
  const inherited = new Set<string>();
  for (const file of frozenFiles(endpoints)) {
    const verdict = await isInherited(file);
    if (verdict.kind !== 'ok') return verdict;
    if (verdict.value) inherited.add(file);
  }
  return ok(frozenChanges(filterEndpoints(endpoints, (file) => !inherited.has(file))));
}
