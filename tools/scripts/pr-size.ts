import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { argv, execPath } from 'node:process';
import { SIZE_EXCEPTIONS } from './size-exceptions.ts';
import type { SizeException } from './size-exceptions.ts';

export const PR_SIZE_WARN_LINES = 1000;
export const PR_SIZE_MAX_LINES = 2000;
export const DEFAULT_BASE_REF = 'origin/main';
export const GENERATED_ATTRIBUTE = 'linguist-generated';
export const SPEC_SUFFIX = '.spec.ts';
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const FORMATTER_ONLY_TRAILER = 'Formatter-only';
export const ENV_BASE = 'PR_SIZE_BASE';
export const ENV_PR = 'PR_NUMBER';
export const ENV_QUEUE_REF = 'PR_SIZE_QUEUE_REF';
export const ENV_REPOSITORY = 'GITHUB_REPOSITORY';
export const QUEUE_REMOTE = 'origin';

const EXIT_PASS = 0;
const EXIT_VIOLATION = 1;
const EXIT_ERROR = 2;
const GIT_OUTPUT_LIMIT = 256 * 1024 * 1024;
const SHORT_SHA_LENGTH = 7;
const PR_HEAD_REF = 'refs/pr-size/head';
const GENERATED_VALUES: readonly string[] = ['true', 'set'];
const NUMSTAT_RECORD = /^(-|\d+)\t(-|\d+)\t([\s\S]*)$/u;
const QUEUE_REF = /^refs\/heads\/gh-readonly-queue\/\S+\/pr-([1-9][0-9]*)-[0-9a-f]{40,64}$/u;
const PR_NUMBER = /^[1-9][0-9]*$/u;
const WARNING_MARK = 'is above 1000;';
const FAILURE_MARK = 'is above the limit of';
const REFUSAL_MARK = 'Formatter-only claim does not hold';

export type PrSizeEnvironment = Readonly<Record<string, string | undefined>>;

export interface Reconciliation {
  readonly total: number;
  readonly applied: number;
}

export interface PrIdentity {
  readonly pr: number | undefined;
  readonly queue: boolean;
  readonly note: string | undefined;
}

export interface VerdictInput {
  readonly added: number;
  readonly repository: string | undefined;
  readonly pr: number | undefined;
  readonly exceptions: readonly SizeException[];
}

export interface Verdict {
  readonly code: 0 | 1;
  readonly lines: readonly string[];
}

export interface FormatterClaim {
  readonly sha: string;
  readonly raw: ReadonlyMap<string, number>;
  readonly w: ReadonlyMap<string, number>;
  readonly refusedPath: string | undefined;
}

type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

interface Context {
  readonly env: PrSizeEnvironment;
  readonly cwd: string;
}

interface GitOutput {
  readonly ok: boolean;
  readonly stdout: Buffer;
}

interface Change {
  readonly status: string;
  readonly path: string;
}

const succeed = <T>(value: T): Result<T> => ({ ok: true, value });
const refuse = (message: string): Result<never> => ({ ok: false, message });

const sum = (counts: ReadonlyMap<string, number>): number =>
  [...counts.values()].reduce((total, count) => total + count, 0);

const shortSha = (sha: string): string => sha.slice(0, SHORT_SHA_LENGTH);

function git(context: Context, args: readonly string[], input?: Buffer | string): GitOutput {
  const result = spawnSync('git', [...args], {
    cwd: context.cwd,
    env: context.env,
    maxBuffer: GIT_OUTPUT_LIMIT,
    ...(input === undefined ? {} : { input }),
  });
  return { ok: result.status === 0, stdout: result.stdout };
}

const text = (output: GitOutput): string => output.stdout.toString('utf8');

function numstat(context: Context, args: readonly string[]): Result<string> {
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

function records(numstatOutput: string): readonly (readonly [string, string])[] {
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

const countSpecLines = (numstatOutput: string, generated: ReadonlySet<string>): number =>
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

function generatedAmong(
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

export const reconcile = (
  raw: ReadonlyMap<string, number>,
  w: ReadonlyMap<string, number>,
  credit: ReadonlyMap<string, number>,
): Reconciliation => {
  const applied = [...raw].map(([changed, count]) =>
    Math.min(credit.get(changed) ?? 0, Math.max(0, count - (w.get(changed) ?? 0))),
  );
  const credited = applied.reduce((total, part) => total + part, 0);
  return { total: sum(raw) - credited, applied: credited };
};

const none = (queue: boolean, note: string): PrIdentity => ({ pr: undefined, queue, note });

export const prIdentity = (env: PrSizeEnvironment): PrIdentity => {
  const number = env[ENV_PR] ?? '';
  const queueRef = env[ENV_QUEUE_REF] ?? '';
  if (queueRef !== '' && number !== '') {
    return none(true, `both ${ENV_PR} and ${ENV_QUEUE_REF} are set`);
  }
  if (queueRef !== '') {
    const queued = QUEUE_REF.exec(queueRef)?.[1];
    return queued === undefined
      ? none(true, `${ENV_QUEUE_REF} is not a merge queue ref`)
      : { pr: Number(queued), queue: true, note: undefined };
  }
  if (number === '') return none(false, `neither ${ENV_PR} nor ${ENV_QUEUE_REF} is set`);
  return PR_NUMBER.test(number)
    ? { pr: Number(number), queue: false, note: undefined }
    : none(false, `${ENV_PR} is not a pull request number`);
};

export const evaluate = ({ added, repository, pr, exceptions }: VerdictInput): Verdict => {
  const granted =
    repository === undefined || pr === undefined
      ? undefined
      : exceptions.find((entry) => entry.repository === repository && entry.pr === pr);
  const limit = granted?.limit ?? PR_SIZE_MAX_LINES;
  const notice =
    granted !== undefined && added > PR_SIZE_MAX_LINES
      ? [
          `pr-size: exception ${granted.decision} for PR #${String(granted.pr)} (issue #${String(granted.issue)}, limit ${String(limit)}): ${granted.reason}`,
        ]
      : [];
  if (added > limit) {
    return {
      code: EXIT_VIOLATION,
      lines: [
        ...notice,
        `pr-size: ${String(added)} added lines ${FAILURE_MARK} ${String(limit)}; split the PR (docs/process.md row I07) or ask the owner for an entry in tools/scripts/size-exceptions.ts`,
      ],
    };
  }
  if (added > PR_SIZE_WARN_LINES) {
    return {
      code: EXIT_PASS,
      lines: [
        ...notice,
        `pr-size: ${String(added)} added lines ${WARNING_MARK} aim to split (limit ${String(limit)})`,
      ],
    };
  }
  return {
    code: EXIT_PASS,
    lines: [
      `pr-size: ${String(added)} added lines (limit ${String(limit)}, warn above ${String(PR_SIZE_WARN_LINES)})`,
    ],
  };
};

export const oxfmtBin = (): string =>
  path.join(
    path.dirname(createRequire(import.meta.url).resolve('oxfmt/package.json')),
    'bin/oxfmt',
  );

function findMergeBase(context: Context, base: string): string | undefined {
  const output = git(context, ['merge-base', base, 'HEAD']);
  const found = text(output).trim();
  return output.ok && found !== '' ? found : undefined;
}

function commitsOf(context: Context, range: string): Result<readonly string[]> {
  const output = git(context, ['rev-list', '--no-merges', range]);
  return output.ok
    ? succeed(
        text(output)
          .split('\n')
          .filter((line) => line !== ''),
      )
    : refuse(`git rev-list failed for ${range}`);
}

function candidates(
  context: Context,
  base: string,
  identity: PrIdentity,
): Result<readonly string[]> {
  if (!identity.queue) return commitsOf(context, `${base}..HEAD`);
  if (identity.pr === undefined) return succeed([]);
  const source = `refs/pull/${String(identity.pr)}/head`;
  const fetched = git(context, ['fetch', '--no-tags', QUEUE_REMOTE, `+${source}:${PR_HEAD_REF}`]);
  return fetched.ok
    ? commitsOf(context, `${base}..${PR_HEAD_REF}`)
    : refuse(`cannot fetch ${source} from ${QUEUE_REMOTE}`);
}

function isClaimed(context: Context, sha: string): boolean {
  const format = `--format=%(trailers:key=${FORMATTER_ONLY_TRAILER},valueonly,separator=%x0A)`;
  return text(git(context, ['log', '-1', format, sha]))
    .split('\n')
    .some((line) => line.trim() === 'true');
}

function changesOf(listing: string): readonly Change[] {
  const tokens = listing.split('\0');
  const changes: Change[] = [];
  let index = 0;
  while (index < tokens.length - 1) {
    const status = tokens[index] ?? '';
    const width = status.startsWith('R') || status.startsWith('C') ? 2 : 1;
    changes.push({ status, path: tokens[index + width] ?? '' });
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

function verifyAll(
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

function creditOf(claims: readonly FormatterClaim[]): ReadonlyMap<string, number> {
  const credit = new Map<string, number>();
  for (const claim of claims.filter((entry) => entry.refusedPath === undefined)) {
    for (const [changed, count] of claim.raw) {
      const earned = Math.max(0, count - (claim.w.get(changed) ?? 0));
      credit.set(changed, (credit.get(changed) ?? 0) + earned);
    }
  }
  return credit;
}

function claimLines(claims: readonly FormatterClaim[], applied: number): readonly string[] {
  const verified = claims.filter((claim) => claim.refusedPath === undefined);
  return [
    ...verified.map(
      (claim) =>
        `pr-size: Formatter-only commit ${shortSha(claim.sha)}: ${String(sum(claim.raw))} raw, ${String(sum(claim.w))} with -w`,
    ),
    ...(verified.length === 0
      ? []
      : [`pr-size: Formatter-only credit applied: ${String(applied)} lines`]),
    ...claims.flatMap((claim) =>
      claim.refusedPath === undefined
        ? []
        : [`pr-size: ${REFUSAL_MARK} for ${shortSha(claim.sha)} (${claim.refusedPath})`],
    ),
  ];
}

function annotate(line: string, actions: boolean): readonly string[] {
  if (!actions) return [line];
  if (line.includes(FAILURE_MARK) || line.includes(REFUSAL_MARK)) return [line, `::error::${line}`];
  return line.includes(WARNING_MARK) ? [line, `::warning::${line}`] : [line];
}

function stop(message: string): number {
  console.error(`pr-size: ${message}`);
  return EXIT_ERROR;
}

function total(
  context: Context,
  mergeBase: string,
  raw: ReadonlyMap<string, number>,
  claims: readonly FormatterClaim[],
): Result<Reconciliation> {
  const credit = creditOf(claims);
  if (credit.size === 0) return succeed({ total: sum(raw), applied: 0 });
  const generated = generatedAmong(context, mergeBase, [...raw.keys()]);
  const spaceless = numstat(context, ['-w', mergeBase, 'HEAD']);
  if (!generated.ok) return generated;
  if (!spaceless.ok) return spaceless;
  return succeed(reconcile(raw, countAddedLines(spaceless.value, generated.value), credit));
}

interface Measurement {
  readonly identity: PrIdentity;
  readonly claims: readonly FormatterClaim[];
  readonly counted: Reconciliation;
  readonly specLines: number;
}

function measure(context: Context, formatter: string): Result<Measurement> {
  const base = context.env[ENV_BASE] ?? '';
  const baseRef = base === '' ? DEFAULT_BASE_REF : base;
  const mergeBase = findMergeBase(context, baseRef);
  if (mergeBase === undefined) {
    return refuse(`no merge base with ${baseRef}; fetch the full history (fetch-depth: 0)`);
  }
  const diff = numstat(context, [mergeBase, 'HEAD']);
  if (!diff.ok) return diff;
  const generated = generatedAmong(
    context,
    mergeBase,
    records(diff.value).map(([, file]) => file),
  );
  if (!generated.ok) return generated;
  const identity = prIdentity(context.env);
  const shas = candidates(context, baseRef, identity);
  if (!shas.ok) return shas;
  const claims = verifyAll(context, formatter, mergeBase, shas.value);
  if (!claims.ok) return claims;
  const raw = countAddedLines(diff.value, generated.value);
  const counted = total(context, mergeBase, raw, claims.value);
  if (!counted.ok) return counted;
  const specLines = countSpecLines(diff.value, generated.value);
  return succeed({ identity, claims: claims.value, counted: counted.value, specLines });
}

function report(
  context: Context,
  exceptions: readonly SizeException[],
  { identity, claims, counted, specLines }: Measurement,
): number {
  const verdict = evaluate({
    added: counted.total,
    repository: context.env[ENV_REPOSITORY],
    pr: identity.pr,
    exceptions,
  });
  const note =
    identity.note === undefined
      ? []
      : [`pr-size: no PR identity (${identity.note}); ordinary limit`];
  const skipped =
    specLines > 0
      ? [`pr-size: ${SPEC_SUFFIX} files not counted: ${String(specLines)} added lines`]
      : [];
  const lines = [...note, ...claimLines(claims, counted.applied), ...skipped, ...verdict.lines];
  const actions = context.env['GITHUB_ACTIONS'] === 'true';
  for (const line of lines.flatMap((entry) => annotate(entry, actions))) console.log(line);
  const refused = claims.some((claim) => claim.refusedPath !== undefined);
  return refused ? EXIT_VIOLATION : verdict.code;
}

function gate(context: Context, exceptions: readonly SizeException[], formatter: string): number {
  const measured = measure(context, formatter);
  return measured.ok ? report(context, exceptions, measured.value) : stop(measured.message);
}

export const main = (
  env: PrSizeEnvironment,
  cwd: string,
  exceptions: readonly SizeException[] = SIZE_EXCEPTIONS,
  formatter: string = oxfmtBin(),
): Promise<number> => Promise.resolve(gate({ env, cwd }, exceptions, formatter));

if (argv[1] !== undefined && realpathSync(argv[1]) === import.meta.filename) {
  process.exitCode = await main(process.env, process.cwd());
}
