import { spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { gitBytesSync, SHORT_SHA_LENGTH } from '@better-effect/tools-io/git';

export const GENERATED_ATTRIBUTE = 'linguist-generated';
export const SPEC_SUFFIX = '.spec.ts';
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const FORMATTER_ONLY_TRAILER = 'Formatter-only';
const GIT_OUTPUT_LIMIT = 256 * 1024 * 1024;
const GENERATED_VALUES: readonly string[] = Object.freeze(['true', 'set']);
const NUMSTAT_RECORD = Object.freeze(/^(-|\d+)\t(-|\d+)\t([\s\S]*)$/u);

export type PrSizeEnvironment = Readonly<Record<string, string | undefined>>;

export interface FormatterClaim {
  readonly sha: string;
  readonly raw: ReadonlyMap<string, number>;
  readonly w: ReadonlyMap<string, number>;
  readonly refusedPath: string | undefined;
}

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

export interface Context {
  readonly env: PrSizeEnvironment;
  readonly cwd: string;
}

interface GitOutput {
  readonly ok: boolean;
  readonly stdout: Buffer;
}

export interface Change {
  readonly status: string;
  readonly from: string;
  readonly path: string;
}

export const succeed = <T>(value: T): Result<T> => ({ ok: true, value });
export const refuse = (message: string): Result<never> => ({ ok: false, message });

export const sum = (counts: ReadonlyMap<string, number>): number =>
  [...counts.values()].reduce((total, count) => total + count, 0);

export const shortSha = (sha: string): string => sha.slice(0, SHORT_SHA_LENGTH);

export function git(context: Context, args: readonly string[], input?: Buffer | string): GitOutput {
  const result = gitBytesSync(context.cwd, args, { env: context.env, input });
  return result.kind === 'ok'
    ? { ok: true, stdout: result.value }
    : { ok: false, stdout: Buffer.alloc(0) };
}

export const text = (output: GitOutput): string => output.stdout.toString('utf8');

export function numstat(context: Context, args: readonly string[]): Result<string> {
  const output = git(context, [
    `--attr-source=${EMPTY_TREE}`,
    'diff',
    '-M',
    '--numstat',
    '-z',
    ...args,
  ]);
  return output.ok ? succeed(text(output)) : refuse(`git diff failed for ${args.join(' ')}`);
}

export function records(numstatOutput: string): readonly (readonly [string, string])[] {
  const tokens = numstatOutput.split('\0');
  const found: (readonly [string, string])[] = [];
  let index = 0;
  while (index < tokens.length) {
    const match = NUMSTAT_RECORD.exec(tokens[index] ?? '');
    const inline = match?.[3];
    const isRename = inline === '';
    const newPath = isRename ? tokens[index + 2] : inline;
    if (match !== null && newPath !== undefined) found.push([match[1] ?? '', newPath]);
    index += isRename ? 3 : 1;
  }
  return found;
}

const isSpec = (changed: string): boolean => changed.endsWith(SPEC_SUFFIX);

function addedWhere(
  numstatOutput: string,
  wanted: (changed: string) => boolean,
): ReadonlyMap<string, number> {
  return new Map(
    records(numstatOutput)
      .filter(([, changed]) => wanted(changed))
      .map(([added, changed]) => [changed, added === '-' ? 0 : Number(added)]),
  );
}

export const countAddedLines = (
  numstatOutput: string,
  generated: ReadonlySet<string>,
): ReadonlyMap<string, number> =>
  addedWhere(numstatOutput, (changed) => !generated.has(changed) && !isSpec(changed));

export const countSpecLines = (numstatOutput: string, generated: ReadonlySet<string>): number =>
  sum(addedWhere(numstatOutput, (changed) => !generated.has(changed) && isSpec(changed)));

function markedGenerated(
  context: Context,
  tree: string,
  paths: readonly string[],
): Result<ReadonlySet<string>> {
  if (paths.length === 0) return succeed(new Set());
  const input = paths.map((changed) => `${changed}\0`).join('');
  const output = git(
    context,
    ['check-attr', '-z', '--stdin', '--source', tree, GENERATED_ATTRIBUTE],
    input,
  );
  if (!output.ok) return refuse(`git check-attr failed at ${tree}`);
  const tokens = text(output).split('\0');
  const marked = new Set<string>();
  for (let index = 0; index + 2 < tokens.length; index += 3) {
    if (GENERATED_VALUES.includes(tokens[index + 2] ?? '')) marked.add(tokens[index] ?? '');
  }
  return succeed(marked);
}

export function generatedAmong(
  context: Context,
  mergeBase: string,
  paths: readonly string[],
): Result<ReadonlySet<string>> {
  const atBase = markedGenerated(context, mergeBase, paths);
  const atHead = markedGenerated(context, 'HEAD', paths);
  if (!atBase.ok) return atBase;
  if (!atHead.ok) return atHead;
  return succeed(new Set([...atBase.value].filter((changed) => atHead.value.has(changed))));
}

export function isClaimed(context: Context, sha: string): boolean {
  const format = `--format=%(trailers:key=${FORMATTER_ONLY_TRAILER},valueonly,separator=%x0A)`;
  return text(git(context, ['log', '-1', format, sha]))
    .split('\n')
    .some((line) => line.trim() === 'true');
}

export function changesOf(listing: string): readonly Change[] {
  const tokens = listing.split('\0');
  const changes: Change[] = [];
  let index = 0;
  while (index < tokens.length - 1) {
    const status = tokens[index] ?? '';
    const width = status.startsWith('R') || status.startsWith('C') ? 2 : 1;
    changes.push({ status, from: tokens[index + 1] ?? '', path: tokens[index + width] ?? '' });
    index += width + 1;
  }
  return changes;
}

function formatted(
  context: Context,
  formatter: string,
  sha: string,
  file: string,
): Result<boolean> {
  const parent = git(context, ['show', `${sha}^:${file}`]);
  const child = git(context, ['show', `${sha}:${file}`]);
  if (!parent.ok || !child.ok) return refuse(`git cannot read ${file} of ${shortSha(sha)}`);
  const result = spawnSync(execPath, [formatter, `--stdin-filepath=${file}`], {
    cwd: context.cwd,
    env: context.env,
    input: parent.stdout,
    maxBuffer: GIT_OUTPUT_LIMIT,
  });
  return result.status === 0
    ? succeed(result.stdout.equals(child.stdout))
    : refuse(`the formatter cannot run on ${file} of ${shortSha(sha)}`);
}

function firstRefused(
  context: Context,
  formatter: string,
  sha: string,
  changes: readonly Change[],
): Result<string | undefined> {
  const unchanged = changes.find((change) => change.status !== 'M');
  if (unchanged !== undefined) return succeed(unchanged.path);
  for (const { path: file } of changes) {
    const same = formatted(context, formatter, sha, file);
    if (!same.ok) return same;
    if (!same.value) return succeed(file);
  }
  return succeed(undefined);
}

function claimCounts(
  context: Context,
  mergeBase: string,
  sha: string,
  paths: readonly string[],
): Result<readonly [ReadonlyMap<string, number>, ReadonlyMap<string, number>]> {
  const generated = generatedAmong(context, mergeBase, paths);
  const raw = numstat(context, [`${sha}^`, sha]);
  const withoutSpace = numstat(context, ['-w', `${sha}^`, sha]);
  if (!generated.ok) return generated;
  if (!raw.ok) return raw;
  if (!withoutSpace.ok) return withoutSpace;
  return succeed([
    countAddedLines(raw.value, generated.value),
    countAddedLines(withoutSpace.value, generated.value),
  ]);
}

function verifyClaim(
  context: Context,
  formatter: string,
  mergeBase: string,
  sha: string,
): Result<FormatterClaim> {
  const listing = git(context, ['diff', '-M', '--name-status', '-z', `${sha}^`, sha]);
  if (!listing.ok) return refuse(`git diff failed for ${shortSha(sha)}`);
  const changes = changesOf(text(listing));
  const refused = firstRefused(context, formatter, sha, changes);
  if (!refused.ok) return refused;
  if (refused.value !== undefined) {
    return succeed({ sha, raw: new Map(), w: new Map(), refusedPath: refused.value });
  }
  const counts = claimCounts(
    context,
    mergeBase,
    sha,
    changes.map((change) => change.path),
  );
  return counts.ok
    ? succeed({ sha, raw: counts.value[0], w: counts.value[1], refusedPath: undefined })
    : counts;
}

export function verifyAll(
  context: Context,
  formatter: string,
  mergeBase: string,
  shas: readonly string[],
): Result<readonly FormatterClaim[]> {
  const claims: FormatterClaim[] = [];
  for (const sha of shas.filter((candidate) => isClaimed(context, candidate))) {
    const claim = verifyClaim(context, formatter, mergeBase, sha);
    if (!claim.ok) return claim;
    claims.push(claim.value);
  }
  return succeed(claims);
}
