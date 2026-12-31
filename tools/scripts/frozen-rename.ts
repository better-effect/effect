import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { git, mergeTree, SHORT_SHA_LENGTH } from '@better-effect/tools-io/git';
import { frozenChanges, readDiffEndpoints } from './frozen-diff.ts';
import { entryOf, mergeBase, refuse, sameEntry } from './frozen-history.ts';
import type { GateFailure, TreeEntry } from './frozen-history.ts';
import {
  RENAME_TRAILER_KEY,
  applyRenames,
  explainChange,
  firstUnexplained,
  renameOf,
} from './rename-text.ts';
import type { Rename } from './rename-text.ts';

export {
  FINAL_NEWLINE,
  LINE_ADDED,
  LINE_REMOVED,
  RENAME_TRAILER_KEY,
  applyRenames,
  explainChange,
  firstUnexplained,
} from './rename-text.ts';
export type { Rename, Unexplained } from './rename-text.ts';

export const RENAME_PASS_NOTICE = 'frozen paths changed only by Rename-only trailers';
export const RENAME_FAIL_HEADING = 'frozen paths changed beyond the Rename-only trailers:';

export type RenameFailure = GateFailure;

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
  const rename = renameOf(text);
  return rename === undefined
    ? refuse(
        `invalid ${RENAME_TRAILER_KEY} trailer "${text}": write <old> -> <new> with two different identifiers`,
      )
    : ok(rename);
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
  const onEverySide = trio.every((entry) => entry.kind === 'ok' && entry.value !== undefined);
  if (!onEverySide) return ok(false);
  const merged = await mergeTree(cwd, { ours: first, base: fork.value, theirs: second });
  if (merged.kind !== 'ok') return merged;
  if (merged.value.conflicted.includes(file)) return ok(false);
  const entry = await entryOf(cwd, merged.value.tree, file);
  return entry.kind === 'ok' ? ok(sameEntry(entry.value, here)) : entry;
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
  let expected = old.value;
  for (const renames of groups) {
    expected = applyRenames(expected, renames);
  }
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
