import {
  changesOf,
  countAddedLines,
  generatedAmong,
  git,
  isClaimed,
  numstat,
  records,
  refuse,
  shortSha,
  succeed,
  sum,
  text,
} from './pr-size-claims.ts';
import type { Change, Context, Result } from './pr-size-claims.ts';
import { RENAME_TRAILER_KEY, explainChange, renameOf } from './rename-text.ts';
import type { Rename } from './rename-text.ts';

export const RENAME_REFUSAL_MARK = 'Rename-only claim does not hold';
const NOT_A_PLAIN_EDIT = 'not a plain edit';
const PLAIN_EDIT = 'M';
const ADDED_FILE = 'A';
const CHANGESET: RegExp = Object.freeze(/^\.changeset\/[^/]+\.md$/u);

type Counts = ReadonlyMap<string, number>;

export interface RenameClaim {
  readonly sha: string;
  readonly names: number;
  readonly raw: Counts;
  readonly uncredited: Counts;
  readonly refused: string | undefined;
}

export interface RenameProof {
  readonly claims: readonly RenameClaim[];
  readonly others: Counts;
}

interface Named {
  readonly renames: readonly Rename[];
  readonly refused: string | undefined;
}

const isHeld = (claim: RenameClaim): boolean => claim.refused === undefined;

function trailersOf(context: Context, sha: string): readonly string[] {
  const format = `--format=%(trailers:key=${RENAME_TRAILER_KEY},valueonly,unfold)`;
  return text(git(context, ['log', '-1', format, sha]))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function namesOf(trailers: readonly string[]): Named {
  const found = trailers.map((trailer) => ({ trailer, rename: renameOf(trailer) }));
  const invalid = found.find(({ rename }) => rename === undefined);
  if (invalid !== undefined) {
    return { renames: [], refused: `invalid trailer "${invalid.trailer}"` };
  }
  const renames = found.flatMap(({ rename }) => (rename === undefined ? [] : [rename]));
  const twice = found.filter(
    ({ rename }) =>
      rename !== undefined &&
      renames.filter((other) => other.oldName === rename.oldName).length > 1,
  );
  const quoted = twice.map(({ trailer }) => `"${trailer}"`).join(' and ');
  return { renames, refused: twice.length === 0 ? undefined : `${quoted} map one name twice` };
}

function addedBy(context: Context, mergeBase: string, sha: string): Result<Counts> {
  const diff = numstat(context, [`${sha}^`, sha]);
  if (!diff.ok) return diff;
  const paths = records(diff.value).map(([, file]) => file);
  const generated = generatedAmong(context, mergeBase, paths);
  return generated.ok ? succeed(countAddedLines(diff.value, generated.value)) : generated;
}

function addedByAll(context: Context, mergeBase: string, shas: readonly string[]): Result<Counts> {
  const total = new Map<string, number>();
  for (const sha of shas) {
    const added = addedBy(context, mergeBase, sha);
    if (!added.ok) return added;
    for (const [file, count] of added.value) total.set(file, (total.get(file) ?? 0) + count);
  }
  return succeed(total);
}

function firstUnexplainedFile(
  context: Context,
  sha: string,
  files: readonly string[],
  renames: readonly Rename[],
): Result<string | undefined> {
  for (const file of files) {
    const before = git(context, ['show', `${sha}^:${file}`]);
    const after = git(context, ['show', `${sha}:${file}`]);
    if (!before.ok || !after.ok) return refuse(`git cannot read ${file} of ${shortSha(sha)}`);
    const unexplained = explainChange(text(before), text(after), renames);
    if (unexplained !== undefined) {
      return succeed(`${file}:${String(unexplained.line)}:${unexplained.token}`);
    }
  }
  return succeed(undefined);
}

function totalOf(parts: readonly Counts[]): Counts {
  const total = new Map<string, number>();
  for (const part of parts) {
    for (const [file, count] of part) total.set(file, (total.get(file) ?? 0) + count);
  }
  return total;
}

const isNewChangeset = (change: Change): boolean =>
  change.status === ADDED_FILE && CHANGESET.test(change.path);

function changesIn(context: Context, sha: string): Result<readonly Change[]> {
  const listing = git(context, ['diff', '-M', '--name-status', '-z', `${sha}^`, sha]);
  return listing.ok
    ? succeed(changesOf(text(listing)))
    : refuse(`git diff failed for ${shortSha(sha)}`);
}

function changesToProve(
  context: Context,
  mergeBase: string,
  changes: readonly Change[],
): Result<readonly Change[]> {
  const paths = changes.flatMap((change) => [change.from, change.path]);
  const generated = generatedAmong(context, mergeBase, paths);
  if (!generated.ok) return generated;
  const isGenerated = (change: Change): boolean =>
    generated.value.has(change.from) && generated.value.has(change.path);
  return succeed(changes.filter((change) => !isNewChangeset(change) && !isGenerated(change)));
}

function refusalOf(
  context: Context,
  sha: string,
  changes: readonly Change[],
  renames: readonly Rename[],
): Result<string | undefined> {
  const moved = changes.find((change) => change.status !== PLAIN_EDIT);
  if (moved !== undefined) return succeed(`${moved.path}: ${NOT_A_PLAIN_EDIT}`);
  return firstUnexplainedFile(
    context,
    sha,
    changes.map((change) => change.path),
    renames,
  );
}

function verifyOne(
  context: Context,
  mergeBase: string,
  sha: string,
  trailers: readonly string[],
): Result<RenameClaim> {
  const named = namesOf(trailers);
  const unproven: RenameClaim = {
    sha,
    names: trailers.length,
    raw: new Map(),
    uncredited: new Map(),
    refused: named.refused,
  };
  if (named.refused !== undefined) return succeed(unproven);
  const changes = changesIn(context, sha);
  if (!changes.ok) return changes;
  const toProve = changesToProve(context, mergeBase, changes.value);
  if (!toProve.ok) return toProve;
  const refused = refusalOf(context, sha, toProve.value, named.renames);
  if (!refused.ok) return refused;
  if (refused.value !== undefined) return succeed({ ...unproven, refused: refused.value });
  const added = addedBy(context, mergeBase, sha);
  if (!added.ok) return added;
  const changesets = new Set(changes.value.filter(isNewChangeset).map((change) => change.path));
  const counted = [...added.value];
  return succeed({
    ...unproven,
    raw: new Map(counted.filter(([file]) => !changesets.has(file))),
    uncredited: new Map(counted.filter(([file]) => changesets.has(file))),
  });
}

export function verifyRenames(
  context: Context,
  mergeBase: string,
  shas: readonly string[],
): Result<RenameProof> {
  const claims: RenameClaim[] = [];
  for (const sha of shas.filter((candidate) => !isClaimed(context, candidate))) {
    const trailers = trailersOf(context, sha);
    if (trailers.length === 0) continue;
    const claim = verifyOne(context, mergeBase, sha, trailers);
    if (!claim.ok) return claim;
    claims.push(claim.value);
  }
  const held = new Set(claims.filter(isHeld).map((claim) => claim.sha));
  if (held.size === 0) return succeed({ claims, others: new Map() });
  const others = addedByAll(
    context,
    mergeBase,
    shas.filter((sha) => !held.has(sha)),
  );
  if (!others.ok) return others;
  const uncredited = claims.map((claim) => claim.uncredited);
  return succeed({ claims, others: totalOf([others.value, ...uncredited]) });
}

export function renameCredit(claims: readonly RenameClaim[]): Counts {
  return totalOf(claims.filter(isHeld).map((claim) => claim.raw));
}

export function renameLines(claims: readonly RenameClaim[], applied: number): readonly string[] {
  const held = claims.filter(isHeld);
  return [
    ...held.map(
      (claim) =>
        `pr-size: Rename-only commit ${shortSha(claim.sha)}: ${String(sum(claim.raw))} lines, ${String(claim.names)} names`,
    ),
    ...(held.length === 0 ? [] : [`pr-size: Rename-only credit applied: ${String(applied)} lines`]),
    ...claims.flatMap((claim) =>
      claim.refused === undefined
        ? []
        : [`pr-size: ${RENAME_REFUSAL_MARK} for ${shortSha(claim.sha)} (${claim.refused})`],
    ),
  ];
}
