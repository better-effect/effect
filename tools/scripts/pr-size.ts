import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { argv } from 'node:process';
import {
  countAddedLines,
  countSpecLines,
  generatedAmong,
  git,
  numstat,
  records,
  refuse,
  SPEC_SUFFIX,
  shortSha,
  succeed,
  sum,
  text,
  verifyAll,
} from './pr-size-claims.ts';
import type { Context, FormatterClaim, PrSizeEnvironment, Result } from './pr-size-claims.ts';
import { RENAME_REFUSAL_MARK, renameCredit, renameLines, verifyRenames } from './pr-size-rename.ts';
import type { RenameClaim } from './pr-size-rename.ts';

export {
  countAddedLines,
  EMPTY_TREE,
  FORMATTER_ONLY_TRAILER,
  GENERATED_ATTRIBUTE,
  SPEC_SUFFIX,
} from './pr-size-claims.ts';
export type { FormatterClaim, PrSizeEnvironment } from './pr-size-claims.ts';

export const PR_SIZE_WARN_LINES = 1000;
export const PR_SIZE_MAX_LINES = 2000;
export const DEFAULT_BASE_REF = 'origin/main';
export const ENV_BASE = 'PR_SIZE_BASE';
export const ENV_PR = 'PR_NUMBER';
export const ENV_QUEUE_REF = 'PR_SIZE_QUEUE_REF';
export const ENV_REPOSITORY = 'GITHUB_REPOSITORY';
export const ENV_LABELS = 'PR_SIZE_LABELS';
export const EXEMPT_LABEL = 'epic-merge';
export const QUEUE_REMOTE = 'origin';
const EXIT_PASS = 0;
const EXIT_VIOLATION = 1;
const EXIT_ERROR = 2;
const PR_HEAD_REF = 'refs/pr-size/head';
const QUEUE_REF = /^refs\/heads\/gh-readonly-queue\/\S+\/pr-([1-9][0-9]*)-[0-9a-f]{40,64}$/u;
const PR_NUMBER = /^[1-9][0-9]*$/u;
const WARNING_MARK = 'is above 1000;';
const FAILURE_MARK = 'is above the limit of';
const REFUSAL_MARK = 'Formatter-only claim does not hold';
const EXEMPT_MARK = 'lifts the limit of';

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
}

export interface Verdict {
  readonly code: 0 | 1;
  readonly lines: readonly string[];
}

export const reconcile = (
  raw: ReadonlyMap<string, number>,
  w: ReadonlyMap<string, number>,
  credit: ReadonlyMap<string, number>,
): Reconciliation => {
  const applied = [...raw].map(([changed, count]) =>
    Math.min(credit.get(changed) ?? 0, Math.max(0, count - (w.get(changed) ?? 0))),
  );
  const credited = applied.reduce((running, part) => running + part, 0);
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

export const evaluate = ({ added }: VerdictInput): Verdict => {
  const limit = PR_SIZE_MAX_LINES;
  if (added > limit) {
    return {
      code: EXIT_VIOLATION,
      lines: [
        `pr-size: ${String(added)} added lines ${FAILURE_MARK} ${String(limit)}; split the PR (ai-sdlc/responsibilities/plan/split-a-large-issue.md)`,
      ],
    };
  }
  if (added > PR_SIZE_WARN_LINES) {
    return {
      code: EXIT_PASS,
      lines: [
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
  const warns = line.includes(WARNING_MARK) || line.includes(RENAME_REFUSAL_MARK);
  return warns ? [line, `::warning::${line}`] : [line];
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
  readonly renames: readonly RenameClaim[];
  readonly counted: Reconciliation;
  readonly renamed: number;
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
  const proof = verifyRenames(context, mergeBase, shas.value);
  if (!proof.ok) return proof;
  const raw = countAddedLines(diff.value, generated.value);
  const counted = total(context, mergeBase, raw, claims.value);
  if (!counted.ok) return counted;
  const { applied: renamed } = reconcile(raw, proof.value.others, renameCredit(proof.value.claims));
  const specLines = countSpecLines(diff.value, generated.value);
  return succeed({
    identity,
    claims: claims.value,
    renames: proof.value.claims,
    counted: { total: counted.value.total - renamed, applied: counted.value.applied },
    renamed,
    specLines,
  });
}

const LABEL_READ_MS = 30_000;
const REPOSITORY_NAME = /^[\w.-]+\/[\w.-]+$/u;

export type LabelReader = (repository: string, pr: number, env: PrSizeEnvironment) => string;

export const ghLabels: LabelReader = (repository, pr, env) => {
  const result = spawnSync(
    'gh',
    ['api', '--paginate', `repos/${repository}/issues/${String(pr)}/labels`, '--jq', '.[].name'],
    { env, encoding: 'utf8', timeout: LABEL_READ_MS },
  );
  return result.status === 0 ? result.stdout.replaceAll('\n', ',') : '';
};

export function labelsOf(
  env: PrSizeEnvironment,
  identity: PrIdentity,
  read: LabelReader = ghLabels,
): string {
  const given = env[ENV_LABELS];
  if (given !== undefined) return given;
  const repository = env[ENV_REPOSITORY] ?? '';
  if (identity.pr === undefined || !REPOSITORY_NAME.test(repository)) return '';
  return read(repository, identity.pr, env);
}

export const isExempt = (labels: string): boolean =>
  labels
    .split(',')
    .map((name) => name.trim())
    .includes(EXEMPT_LABEL);

function verdictOf(env: PrSizeEnvironment, identity: PrIdentity, added: number): Verdict {
  const verdict = evaluate({ added });
  if (verdict.code === EXIT_PASS || !isExempt(labelsOf(env, identity))) return verdict;
  return {
    code: EXIT_PASS,
    lines: [
      `pr-size: ${String(added)} added lines; the label ${EXEMPT_LABEL} ${EXEMPT_MARK} ${String(PR_SIZE_MAX_LINES)} for this pull request`,
    ],
  };
}

function report(
  context: Context,
  { identity, claims, renames, counted, renamed, specLines }: Measurement,
): number {
  const verdict = verdictOf(context.env, identity, counted.total);
  const note =
    identity.note === undefined
      ? []
      : [`pr-size: no PR identity (${identity.note}); ordinary limit`];
  const skipped =
    specLines > 0
      ? [`pr-size: ${SPEC_SUFFIX} files not counted: ${String(specLines)} added lines`]
      : [];
  const lines = [
    ...note,
    ...claimLines(claims, counted.applied),
    ...renameLines(renames, renamed),
    ...skipped,
    ...verdict.lines,
  ];
  const actions = context.env['GITHUB_ACTIONS'] === 'true';
  for (const line of lines.flatMap((entry) => annotate(entry, actions))) console.log(line);
  const refused = claims.some((claim) => claim.refusedPath !== undefined);
  return refused ? EXIT_VIOLATION : verdict.code;
}

function gate(context: Context, formatter: string): number {
  const measured = measure(context, formatter);
  return measured.ok ? report(context, measured.value) : stop(measured.message);
}

export function main(env: PrSizeEnvironment, cwd: string, formatter: string = oxfmtBin()): number {
  return gate({ env, cwd }, formatter);
}

if (argv[1] !== undefined && realpathSync(argv[1]) === import.meta.filename) {
  process.exitCode = main(process.env, process.cwd());
}
