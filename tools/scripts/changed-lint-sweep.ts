import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import type { SweepError, Sweeper } from './airlocks/eslint-fix.ts';
import { isOxlintEntry } from './airlocks/oxlint-fix.ts';
import { git } from './changed-lint-files.ts';
import type { Environment, SweepRange } from './changed-lint-files.ts';

export const SWEEP_TRAILER = 'Mechanical-sweep';
export const NO_AUTOFIX = 'changed-lint has no autofix for this rule';
export const NO_REPLAY = 'changed-lint has no replay for this rule';
export const SHORT_SHA_LENGTH = 7;
export const COMMIT_START = '\u0001';
export const FIELD_SEPARATOR = '\u001f';
export const HEADER_END = '\u001e';
export const LOG_FORMAT = `--format=%x01%H%x1f%(trailers:key=${SWEEP_TRAILER},valueonly,separator=%x1f)%x1e`;

export interface SweepCommit {
  readonly sha: string;
  readonly rules: readonly string[];
  readonly files: readonly string[];
}

export interface SweepContext {
  readonly root: string;
  readonly range: SweepRange;
  readonly environment: Environment;
  readonly sweeper: Sweeper;
}

export type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

export interface SweepReport {
  readonly notices: readonly string[];
  readonly failures: readonly string[];
  readonly remaining: readonly string[];
}

interface Checked {
  readonly skipped: ReadonlyMap<string, readonly string[]>;
  readonly differing: readonly string[];
}

type Chains = ReadonlyMap<string, readonly string[]>;
type Fixable = ReadonlyMap<string, boolean>;

const reasonOf = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown);

export function settled<T>(outcome: Result<T, SweepError>): Outcome<T> {
  switch (outcome.kind) {
    case 'ok':
      return { ok: true, value: outcome.value };
    case 'failure':
      return { ok: false, reason: outcome.error.message };
    case 'defect':
      return { ok: false, reason: reasonOf(outcome.defect) };
    case 'aborted':
      return { ok: false, reason: reasonOf(outcome.reason) };
    default:
      return outcome satisfies never;
  }
}

function parseCommit(record: string): SweepCommit {
  const end = record.indexOf(HEADER_END);
  const [sha = '', ...rules] = record.slice(0, end).split(FIELD_SEPARATOR);
  const names = record
    .slice(end + HEADER_END.length)
    .split('\0')
    .map((name) => name.replace(/^\n/u, ''));
  return {
    sha,
    rules: rules.map((rule) => rule.trim()).filter((rule) => rule !== ''),
    files: names.filter((name) => name !== ''),
  };
}

export function parseCommits(listing: string): readonly SweepCommit[] {
  return listing
    .split(COMMIT_START)
    .filter((record) => record.includes(HEADER_END))
    .map(parseCommit);
}

const withRules = (chain: readonly string[], rules: readonly string[]): readonly string[] => [
  ...chain,
  ...rules.filter((rule) => !chain.includes(rule)),
];

export function chainsOf(commits: readonly SweepCommit[]): Chains {
  const chains = new Map<string, readonly string[]>();
  for (const { rules, files } of commits.filter((commit) => commit.rules.length > 0)) {
    for (const file of files) chains.set(file, withRules(chains.get(file) ?? [], rules));
  }
  return chains;
}

function leftAlone(
  commits: readonly SweepCommit[],
  commit: SweepCommit,
  index: number,
): readonly string[] {
  const later = commits.slice(index + 1).filter(({ rules }) => rules.length === 0);
  return commit.files.filter((file) => !later.some((hand) => hand.files.includes(file)));
}

export const missingFixOf = (rule: string): string =>
  isOxlintEntry(rule) ? NO_REPLAY : NO_AUTOFIX;

export function unfixableOf(commits: readonly SweepCommit[], fixable: Fixable): readonly string[] {
  return commits.flatMap((commit, index) => {
    const left = leftAlone(commits, commit, index);
    const sha = commit.sha.slice(0, SHORT_SHA_LENGTH);
    return left.length === 0
      ? []
      : commit.rules
          .filter((rule) => fixable.get(rule) === false)
          .map(
            (rule) =>
              `changed-lint: ${SWEEP_TRAILER} ${rule} in ${sha}: ${missingFixOf(rule)}; change ${left.join(', ')} in a hand-edit commit without the trailer`,
          );
  });
}

export const skipLine = (rules: readonly string[], files: readonly string[]): string =>
  `changed-lint: ${SWEEP_TRAILER} ${rules.join(', ')}: skipped ${files.join(', ')}`;

export const differsLine = (file: string, rules: readonly string[]): string =>
  `changed-lint: ${file} differs from the output of ${SWEEP_TRAILER} ${rules.join(', ')}; linted in full`;

async function fixableRules(
  commits: readonly SweepCommit[],
  sweeper: Sweeper,
): Promise<Outcome<Fixable>> {
  const probes = new Map<string, string>();
  for (const { rules, files } of commits) {
    const [file] = files;
    for (const rule of rules) if (file !== undefined && !probes.has(rule)) probes.set(rule, file);
  }
  const answers = new Map<string, boolean>();
  for (const [rule, file] of probes) {
    const answer = settled(await sweeper.hasAutofix(file, rule));
    if (!answer.ok) return answer;
    answers.set(rule, answer.value);
  }
  return { ok: true, value: answers };
}

async function expectedText(
  context: SweepContext,
  file: string,
  chain: readonly string[],
): Promise<Outcome<string | undefined>> {
  const base = git(context.root, ['show', `${context.range.base}:${file}`], context.environment);
  if (!base.ok) return { ok: true, value: undefined };
  let text = base.output;
  for (const rule of chain) {
    const swept = settled(await context.sweeper.sweptText(file, rule, text));
    if (!swept.ok) return swept;
    text = swept.value;
  }
  return { ok: true, value: text };
}

async function checkFiles(
  context: SweepContext,
  files: readonly string[],
  chains: Chains,
  fixable: Fixable,
): Promise<Outcome<Checked>> {
  const skipped = new Map<string, string[]>();
  const differing: string[] = [];
  for (const file of files) {
    const chain = chains.get(file);
    if (chain === undefined || chain.some((rule) => fixable.get(rule) !== true)) continue;
    const expected = await expectedText(context, file, chain);
    if (!expected.ok) return expected;
    if (expected.value === undefined) continue;
    const current = readFileSync(path.join(context.root, file), 'utf8');
    if (expected.value !== current) {
      differing.push(differsLine(file, chain));
      continue;
    }
    const key = chain.join('\0');
    skipped.set(key, [...(skipped.get(key) ?? []), file]);
  }
  return { ok: true, value: { skipped, differing } };
}

export async function verifySweeps(
  context: SweepContext,
  files: readonly string[],
): Promise<Outcome<SweepReport>> {
  const { root, range, environment, sweeper } = context;
  const args = ['log', '-z', '--no-merges', '--reverse', '--no-renames', '--name-only'];
  const listing = git(root, [...args, LOG_FORMAT, `${range.base}..${range.head}`], environment);
  if (!listing.ok) return { ok: false, reason: `git log failed: ${listing.detail}` };
  const commits = parseCommits(listing.output);
  if (commits.every(({ rules }) => rules.length === 0)) {
    return { ok: true, value: { notices: [], failures: [], remaining: files } };
  }
  const fixable = await fixableRules(commits, sweeper);
  if (!fixable.ok) return fixable;
  const checked = await checkFiles(context, files, chainsOf(commits), fixable.value);
  if (!checked.ok) return checked;
  const { skipped, differing } = checked.value;
  const done = new Set([...skipped.values()].flat());
  const skips = [...skipped].map(([key, names]) => skipLine(key.split('\0'), names));
  return {
    ok: true,
    value: {
      notices: [...skips, ...differing],
      failures: unfixableOf(commits, fixable.value),
      remaining: files.filter((file) => !done.has(file)),
    },
  };
}
