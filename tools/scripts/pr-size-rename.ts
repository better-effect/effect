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
import type { Context, Result } from './pr-size-claims.ts';
import { RENAME_TRAILER_KEY, explainChange, renameOf } from './rename-text.ts';
import type { Rename } from './rename-text.ts';

export const RENAME_REFUSAL_MARK = 'Rename-only claim does not hold';
const NOT_A_PLAIN_EDIT = 'not a plain edit';
const PLAIN_EDIT = 'M';

type Counts = ReadonlyMap<string, number>;

export interface RenameClaim {
  readonly sha: string;
  readonly names: number;
  readonly raw: Counts;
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

function refusalOf(
  context: Context,
  sha: string,
  renames: readonly Rename[],
): Result<string | undefined> {
  const listing = git(context, ['diff', '-M', '--name-status', '-z', `${sha}^`, sha]);
  if (!listing.ok) return refuse(`git diff failed for ${shortSha(sha)}`);
  const changes = changesOf(text(listing));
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
  const refused =
    named.refused === undefined ? refusalOf(context, sha, named.renames) : succeed(named.refused);
  if (!refused.ok) return refused;
  const names = trailers.length;
  if (refused.value !== undefined) {
    return succeed({ sha, names, raw: new Map(), refused: refused.value });
  }
  const raw = addedBy(context, mergeBase, sha);
  return raw.ok ? succeed({ sha, names, raw: raw.value, refused: undefined }) : raw;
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
  return others.ok ? succeed({ claims, others: others.value }) : others;
}

export function renameCredit(claims: readonly RenameClaim[]): Counts {
  const credit = new Map<string, number>();
  for (const claim of claims.filter(isHeld)) {
    for (const [file, count] of claim.raw) credit.set(file, (credit.get(file) ?? 0) + count);
  }
  return credit;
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
