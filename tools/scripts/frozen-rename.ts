import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { git, gitBlob, hashBytes, mergeFile } from './airlocks/git.ts';
import { frozenChanges, readDiffEndpoints } from './frozen-diff.ts';
import { entryOf, mergeBase, refuse } from './frozen-history.ts';
import type { GateFailure, TreeEntry } from './frozen-history.ts';

export const RENAME_TRAILER_KEY = 'Rename-only';
export const LINE_ADDED = 'line added';
export const LINE_REMOVED = 'line removed';
export const FINAL_NEWLINE = 'final newline';
export const RENAME_PASS_NOTICE = 'frozen paths changed only by Rename-only trailers';
export const RENAME_FAIL_HEADING = 'frozen paths changed beyond the Rename-only trailers:';

const ARROW = '->';
const IDENTIFIER: RegExp = Object.freeze(/^[A-Za-z_$][\w$]*$/u);
const SHORT_SHA_LENGTH = 7;
const NO_TOKEN = '';

export interface Rename {
  readonly oldName: string;
  readonly newName: string;
}

export type RenameFailure = GateFailure;

export interface Unexplained {
  readonly line: number;
  readonly token: string;
}

export interface RenameVerdict {
  readonly names: number;
  readonly problems: readonly string[];
}

interface Step {
  readonly sha: string;
  readonly parents: readonly string[];
  readonly trailers: readonly string[];
}

interface Proof {
  readonly names: number;
  readonly problems: readonly string[];
  readonly touched: ReadonlyMap<string, readonly (readonly Rename[])[]>;
}

type Checked<Value> = Promise<Result<Value, GateFailure>>;

export function parseRenameTrailer(text: string): Result<Rename, RenameFailure> {
  const parts = text.split(ARROW).map((part) => part.trim());
  const [oldName = NO_TOKEN, newName = NO_TOKEN] = parts;
  const valid =
    parts.length === 2 &&
    IDENTIFIER.test(oldName) &&
    IDENTIFIER.test(newName) &&
    oldName !== newName;
  return valid
    ? ok({ oldName, newName })
    : refuse(
        `invalid ${RENAME_TRAILER_KEY} trailer "${text}": write <old> -> <new> with two different identifiers`,
      );
}

export function applyRenames(text: string, renames: readonly Rename[]): string {
  if (renames.length === 0) return text;
  const replacement = new Map(renames.map((rename) => [rename.oldName, rename.newName]));
  const names = [...replacement.keys()]
    .toSorted((left, right) => right.length - left.length)
    .map((name) => name.replaceAll('$', String.raw`\$`));
  const pattern = new RegExp(`(?<![\\w$])(?:${names.join('|')})(?![\\w$])`, 'gu');
  return text.replace(pattern, (name) => replacement.get(name) ?? name);
}

function linesOf(text: string): readonly string[] {
  const lines = text.split('\n');
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

function tokensOf(line: string): readonly string[] {
  return line.match(/[\w$]+|[^\s\w$]/gu) ?? [];
}

function tokenOf(expected: string, actual: string): string {
  const known = new Set(tokensOf(expected));
  const found = tokensOf(actual).find((token) => !known.has(token));
  return found ?? (actual.trim() === '' ? LINE_REMOVED : actual.trim());
}

function lengthDifference(want: number, got: number): Unexplained | undefined {
  const common = Math.min(want, got);
  if (got > want) return { line: common + 1, token: LINE_ADDED };
  return want > got ? { line: common + 1, token: LINE_REMOVED } : undefined;
}

export function firstUnexplained(expected: string, actual: string): Unexplained | undefined {
  const want = linesOf(expected);
  const got = linesOf(actual);
  const at = want.findIndex((line, index) => line !== got[index] && index < got.length);
  if (at !== -1) return { line: at + 1, token: tokenOf(want[at] ?? '', got[at] ?? '') };
  const counted = lengthDifference(want.length, got.length);
  if (counted !== undefined || expected === actual) return counted;
  return { line: got.length, token: FINAL_NEWLINE };
}

export function explainChange(
  before: string,
  after: string,
  renames: readonly Rename[],
): Unexplained | undefined {
  return firstUnexplained(applyRenames(before, renames), after);
}

const shortOf = (sha: string): string => sha.slice(0, SHORT_SHA_LENGTH);

async function trailersOf(cwd: string, sha: string): Checked<readonly string[]> {
  const format = `--format=%(trailers:key=${RENAME_TRAILER_KEY},valueonly,unfold)`;
  const output = await git(cwd, ['show', '-s', format, sha]);
  if (output.kind !== 'ok') return output;
  return ok(output.value.split('\n').filter((trailer) => trailer.trim() !== ''));
}

async function stepsOf(cwd: string, from: string): Checked<readonly Step[]> {
  const listed = await git(cwd, [
    'rev-list',
    '--reverse',
    '--topo-order',
    '--parents',
    `${from}..HEAD`,
  ]);
  if (listed.kind !== 'ok') return listed;
  const steps: Step[] = [];
  for (const line of listed.value.split('\n').filter((entry) => entry !== '')) {
    const [sha = '', ...parents] = line.split(' ');
    const trailers = await trailersOf(cwd, sha);
    if (trailers.kind !== 'ok') return trailers;
    steps.push({ sha, parents, trailers: trailers.value.map((trailer) => trailer.trim()) });
  }
  return ok(steps);
}

interface Named {
  readonly renames: readonly Rename[];
  readonly problems: readonly string[];
}

function clashes(renames: readonly Rename[], rename: Rename): boolean {
  return renames.some(
    (other) =>
      other !== rename &&
      (other.oldName === rename.oldName ||
        other.oldName === rename.newName ||
        other.newName === rename.oldName),
  );
}

function renamesOf(step: Step): Named {
  const parsed = step.trailers.map((text) => ({ text, outcome: parseRenameTrailer(text) }));
  const short = shortOf(step.sha);
  const refused = parsed.flatMap(({ outcome }) =>
    outcome.kind === 'failure' ? [`${outcome.error.message} (${short})`] : [],
  );
  if (refused.length > 0) return { renames: [], problems: refused };
  const renames = parsed.flatMap(({ outcome }) => (outcome.kind === 'ok' ? [outcome.value] : []));
  const clashing = parsed.filter(
    ({ outcome }) => outcome.kind === 'ok' && clashes(renames, outcome.value),
  );
  const quoted = clashing.map(({ text }) => `"${text}"`).join(' and ');
  const message = `${quoted} name one token twice or chain: write each name once (${short})`;
  return { renames, problems: clashing.length === 0 ? [] : [message] };
}

async function changedFrozen(cwd: string, from: string, to: string): Checked<readonly string[]> {
  const endpoints = await readDiffEndpoints(cwd, [from, to]);
  return endpoints.kind === 'ok' ? ok(frozenChanges(endpoints.value)) : endpoints;
}

async function textOf(cwd: string, entry: TreeEntry): Checked<string> {
  return git(cwd, ['cat-file', 'blob', entry.id]);
}

async function proveFile(
  cwd: string,
  edge: { readonly parent: string; readonly sha: string },
  file: string,
  renames: readonly Rename[],
): Checked<string | undefined> {
  const before = await entryOf(cwd, edge.parent, file);
  if (before.kind !== 'ok') return before;
  const after = await entryOf(cwd, edge.sha, file);
  if (after.kind !== 'ok') return after;
  if (before.value === undefined) return ok(`${file}: file added`);
  if (after.value === undefined) return ok(`${file}: file removed`);
  if (before.value.mode !== after.value.mode) return ok(`${file}: mode changed`);
  const old = await textOf(cwd, before.value);
  if (old.kind !== 'ok') return old;
  const now = await textOf(cwd, after.value);
  if (now.kind !== 'ok') return now;
  const bad = explainChange(old.value, now.value, renames);
  return ok(bad === undefined ? undefined : `${file}:${String(bad.line)}:${bad.token}`);
}

async function proveStep(cwd: string, step: Step): Checked<Proof> {
  const [parent] = step.parents;
  const files = parent === undefined ? ok([]) : await changedFrozen(cwd, parent, step.sha);
  if (files.kind !== 'ok') return files;
  const short = shortOf(step.sha);
  const named = renamesOf(step);
  const none: Proof = { names: named.renames.length, problems: named.problems, touched: new Map() };
  if (files.value.length === 0 || parent === undefined || named.problems.length > 0) {
    return ok(none);
  }
  if (step.trailers.length === 0) {
    const lines = files.value.map(
      (file) => `${file}: changed without a ${RENAME_TRAILER_KEY} trailer (${short})`,
    );
    return ok({ ...none, problems: lines });
  }
  const problems: string[] = [];
  for (const file of files.value) {
    const found = await proveFile(cwd, { parent, sha: step.sha }, file, named.renames);
    if (found.kind !== 'ok') return found;
    if (found.value !== undefined) problems.push(`${found.value} (${short})`);
  }
  const touched = new Map(files.value.map((file) => [file, [named.renames]]));
  return ok({ ...none, problems, touched });
}

async function cleanMergeId(
  cwd: string,
  entries: readonly [TreeEntry, TreeEntry, TreeEntry],
): Checked<string | undefined> {
  const [ours, base, theirs] = entries;
  const left = await gitBlob(cwd, ours.id);
  if (left.kind !== 'ok') return left;
  const middle = await gitBlob(cwd, base.id);
  if (middle.kind !== 'ok') return middle;
  const right = await gitBlob(cwd, theirs.id);
  if (right.kind !== 'ok') return right;
  const merged = await mergeFile(cwd, {
    ours: left.value,
    base: middle.value,
    theirs: right.value,
  });
  if (merged.kind !== 'ok' || merged.value === undefined) {
    return merged.kind === 'ok' ? ok(undefined) : merged;
  }
  return hashBytes(cwd, merged.value);
}

async function equalsParent(
  cwd: string,
  others: readonly string[],
  file: string,
  here: TreeEntry,
): Checked<boolean> {
  for (const other of others) {
    const there = await entryOf(cwd, other, file);
    if (there.kind !== 'ok') return there;
    if (there.value?.id === here.id) return ok(true);
  }
  return ok(false);
}

async function isCleanMerge(
  cwd: string,
  parents: readonly [string, string],
  file: string,
  here: TreeEntry,
): Checked<boolean> {
  const [first, second] = parents;
  const fork = await mergeBase(cwd, first, second);
  if (fork.kind !== 'ok') return fork;
  const trio = await Promise.all(
    [first, fork.value, second].map(async (rev) => entryOf(cwd, rev, file)),
  );
  const entries = trio.flatMap((entry) =>
    entry.kind === 'ok' && entry.value !== undefined ? [entry.value] : [],
  );
  const [ours, base, theirs] = entries;
  if (ours === undefined || base === undefined || theirs === undefined) return ok(false);
  const merged = await cleanMergeId(cwd, [ours, base, theirs]);
  return merged.kind === 'ok' ? ok(merged.value === here.id) : merged;
}

async function mergeExplains(cwd: string, step: Step, file: string): Checked<boolean> {
  const here = await entryOf(cwd, step.sha, file);
  if (here.kind !== 'ok') return here;
  if (here.value === undefined) return ok(false);
  const [first = '', ...others] = step.parents;
  const same = await equalsParent(cwd, others, file, here.value);
  if (same.kind !== 'ok' || same.value) return same;
  const [second] = others;
  if (second === undefined || others.length > 1) return ok(false);
  return isCleanMerge(cwd, [first, second], file, here.value);
}

async function proveMerge(cwd: string, step: Step): Checked<readonly string[]> {
  const [first] = step.parents;
  if (first === undefined) return ok([]);
  const files = await changedFrozen(cwd, first, step.sha);
  if (files.kind !== 'ok') return files;
  const problems: string[] = [];
  for (const file of files.value) {
    const explained = await mergeExplains(cwd, step, file);
    if (explained.kind !== 'ok') return explained;
    if (!explained.value) problems.push(`${file}: changed by the merge ${shortOf(step.sha)}`);
  }
  return ok(problems);
}

async function chainProblem(
  cwd: string,
  from: string,
  file: string,
  groups: readonly (readonly Rename[])[],
): Checked<string | undefined> {
  const start = await entryOf(cwd, from, file);
  if (start.kind !== 'ok') return start;
  const end = await entryOf(cwd, 'HEAD', file);
  if (end.kind !== 'ok') return end;
  if (start.value === undefined || end.value === undefined) return ok(undefined);
  const old = await textOf(cwd, start.value);
  if (old.kind !== 'ok') return old;
  const now = await textOf(cwd, end.value);
  if (now.kind !== 'ok') return now;
  const expected = groups.reduce((text, renames) => applyRenames(text, renames), old.value);
  const bad = firstUnexplained(expected, now.value);
  return ok(bad === undefined ? undefined : `${file}:${String(bad.line)}:${bad.token}`);
}

async function proveChain(
  cwd: string,
  from: string,
  touched: ReadonlyMap<string, readonly (readonly Rename[])[]>,
): Checked<readonly string[]> {
  const files = await changedFrozen(cwd, from, 'HEAD');
  if (files.kind !== 'ok') return files;
  const problems: string[] = [];
  for (const file of files.value) {
    const found = await chainProblem(cwd, from, file, touched.get(file) ?? []);
    if (found.kind !== 'ok') return found;
    if (found.value !== undefined) problems.push(found.value);
  }
  return ok(problems);
}

async function proveAll(cwd: string, steps: readonly Step[]): Checked<Proof> {
  let names = 0;
  const problems: string[] = [];
  const touched = new Map<string, readonly (readonly Rename[])[]>();
  for (const step of steps) {
    const merged = step.parents.length > 1;
    const proof = merged
      ? ok({ names: 0, problems: [], touched: new Map<string, readonly (readonly Rename[])[]>() })
      : await proveStep(cwd, step);
    if (proof.kind !== 'ok') return proof;
    const own = merged ? await proveMerge(cwd, step) : ok(proof.value.problems);
    if (own.kind !== 'ok') return own;
    names += proof.value.names;
    problems.push(...own.value);
    for (const [file, groups] of proof.value.touched) {
      touched.set(file, [...(touched.get(file) ?? []), ...groups]);
    }
  }
  return ok({ names, problems, touched });
}

export async function renameRepair(
  cwd: string,
  from: string,
): Promise<Result<RenameVerdict | undefined, RenameFailure>> {
  const steps = await stepsOf(cwd, from);
  if (steps.kind !== 'ok') return steps;
  const walked = steps.value.filter((step) => step.parents.length < 2);
  if (!walked.some((step) => step.trailers.length > 0)) return ok(undefined);
  const proof = await proveAll(cwd, steps.value);
  if (proof.kind !== 'ok') return proof;
  const chain =
    proof.value.problems.length === 0 ? await proveChain(cwd, from, proof.value.touched) : ok([]);
  if (chain.kind !== 'ok') return chain;
  return ok({ names: proof.value.names, problems: [...proof.value.problems, ...chain.value] });
}
