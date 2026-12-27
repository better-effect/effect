import { readFileSync } from 'node:fs';
import path from 'node:path';
import { causeOf, ok, panic } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { ESLint, Linter } from 'eslint';
import { isRecordOrArray, isString, propertyOf } from '@better-effect/kernel/guards';
import { calculatedConfig, eslintFor, formatText, lintedOutput } from './airlocks/eslint-fix.ts';
import { fixedText, printedConfig } from './airlocks/oxlint-fix.ts';
import type { SweepError } from './sweep-error.ts';
import { SHORT_SHA_LENGTH } from '@better-effect/tools-io/git';
import { git } from '@better-effect/tools-changed-files/changed-files';
import type { SweepRange } from '@better-effect/tools-changed-files/changed-files';
import type { Environment } from '@better-effect/tools-changed-files/pr-identity';

export const SWEEP_TRAILER = 'Mechanical-sweep';
export const NO_AUTOFIX = 'changed-lint has no autofix for this rule';
export const NO_REPLAY = 'changed-lint has no replay for this rule';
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

export function settled<T>(outcome: Result<T, { readonly message: string }>): Outcome<T> {
  if (outcome.kind === 'ok') return { ok: true, value: outcome.value };
  if (outcome.kind === 'failure') return { ok: false, reason: outcome.error.message };
  return panic(causeOf(outcome));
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

export const OXLINT_SUFFIX = ' (oxlint --fix-suggestions)';
export const CORE_PLUGIN_KEY = '@';
export const FIXABLE_VALUES: readonly string[] = Object.freeze(['code', 'whitespace']);

const OFF_LEVELS: readonly unknown[] = Object.freeze(['allow', 'off', 0]);
const NO_DEFAULT_RULES = Object.freeze({ correctness: 'off' });

export type Format = (file: string, text: string) => Result<string, SweepError>;

export interface OxlintReplay {
  readonly hasReplay: (rule: string) => Promise<Result<boolean, SweepError>>;
  readonly replayedText: (
    file: string,
    rule: string,
    text: string,
  ) => Promise<Result<string, SweepError>>;
}

export interface Sweeper {
  readonly hasAutofix: (file: string, rule: string) => Promise<Result<boolean, SweepError>>;
  readonly sweptText: (
    file: string,
    rule: string,
    text: string,
  ) => Promise<Result<string, SweepError>>;
}

type Rules = Readonly<Record<string, unknown>>;

interface RuleOverride {
  readonly files: unknown;
  readonly excludeFiles: unknown;
  readonly plugins: unknown;
  readonly rules: Rules;
}

interface RuleConfig {
  readonly plugins: unknown;
  readonly categories: Rules;
  readonly ignorePatterns: unknown;
  readonly rules: Rules;
  readonly overrides: readonly RuleOverride[];
}

export const isOxlintEntry = (entry: string): boolean => entry.endsWith(OXLINT_SUFFIX);

export const ruleOfEntry = (entry: string): string =>
  isOxlintEntry(entry) ? entry.slice(0, -OXLINT_SUFFIX.length) : entry;

function ownField(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && Object.hasOwn(value, key)
    ? Reflect.get(value, key)
    : undefined;
}

function onlyRule(section: unknown, rule: string): Rules {
  const setting = ownField(ownField(section, 'rules'), rule);
  return setting === undefined ? {} : { [rule]: setting };
}

function derivedConfig(printed: unknown, rule: string): RuleConfig {
  const listed = ownField(printed, 'overrides');
  const overrides: readonly unknown[] = Array.isArray(listed) ? listed : [];
  return {
    plugins: ownField(printed, 'plugins'),
    categories: NO_DEFAULT_RULES,
    ignorePatterns: ownField(printed, 'ignorePatterns'),
    rules: onlyRule(printed, rule),
    overrides: overrides
      .map((override) => ({
        files: ownField(override, 'files'),
        excludeFiles: ownField(override, 'excludeFiles'),
        plugins: ownField(override, 'plugins') ?? undefined,
        rules: onlyRule(override, rule),
      }))
      .filter(({ rules }) => Object.keys(rules).length > 0),
  };
}

function isOn(setting: unknown): boolean {
  const entries: readonly unknown[] = Array.isArray(setting) ? setting : [setting];
  const [level] = entries;
  return level !== undefined && !OFF_LEVELS.includes(level);
}

function carriesRule({ rules, overrides }: RuleConfig, rule: string): boolean {
  return [rules, ...overrides.map((override) => override.rules)].some((section) =>
    isOn(ownField(section, rule)),
  );
}

export function createOxlintReplay(root: string, format: Format): OxlintReplay {
  const configs = new Map<string, RuleConfig>();
  const configOf = (rule: string): Result<RuleConfig, SweepError> => {
    const known = configs.get(rule);
    if (known !== undefined) return ok(known);
    const printed = printedConfig(root);
    if (printed.kind !== 'ok') return printed;
    const derived = derivedConfig(printed.value, rule);
    configs.set(rule, derived);
    return ok(derived);
  };
  return {
    hasReplay: async (rule) => {
      const config = configOf(rule);
      return await Promise.resolve(
        config.kind === 'ok' ? ok(carriesRule(config.value, rule)) : config,
      );
    },
    replayedText: async (file, rule, text) => {
      const config = configOf(rule);
      if (config.kind !== 'ok') return await Promise.resolve(config);
      const fixed = fixedText(file, config.value, text);
      return await Promise.resolve(
        fixed.kind === 'ok' && fixed.value !== text ? format(file, fixed.value) : fixed,
      );
    },
  };
}

export function pluginKeyOf(rule: string): string {
  const slash = rule.lastIndexOf('/');
  return slash < 0 ? CORE_PLUGIN_KEY : rule.slice(0, slash);
}

export function ruleNameOf(rule: string): string {
  return rule.slice(rule.lastIndexOf('/') + 1);
}

function isFixable(calculated: unknown, rule: string): boolean {
  const plugins = propertyOf(calculated, 'plugins', isRecordOrArray);
  const plugin = propertyOf(plugins, pluginKeyOf(rule), isRecordOrArray);
  const rules = propertyOf(plugin, 'rules', isRecordOrArray);
  const entry = propertyOf(rules, ruleNameOf(rule), isRecordOrArray);
  const meta = propertyOf(entry, 'meta', isRecordOrArray);
  const fixable = propertyOf(meta, 'fixable', isString);
  return fixable !== undefined && FIXABLE_VALUES.includes(fixable);
}

export function createSweeper(
  config: readonly Linter.Config[],
  root: string,
  configRoot = root,
): Sweeper {
  const eslints = new Map<string, ESLint>();
  const eslintOf = (rule: string | undefined): Result<ESLint, SweepError> => {
    const key = rule ?? '';
    const known = eslints.get(key);
    if (known !== undefined) return ok(known);
    const created = eslintFor(root, config, rule);
    if (created.kind === 'ok') eslints.set(key, created.value);
    return created;
  };
  const oxlint = createOxlintReplay(configRoot, (file, text) => formatText(configRoot, file, text));
  return {
    hasAutofix: async (file, rule) => {
      if (isOxlintEntry(rule)) return await oxlint.hasReplay(ruleOfEntry(rule));
      const reader = eslintOf(undefined);
      if (reader.kind !== 'ok') return reader;
      const calculated = await calculatedConfig(reader.value, path.join(root, file));
      return calculated.kind === 'ok' ? ok(isFixable(calculated.value, rule)) : calculated;
    },
    sweptText: async (file, rule, text) => {
      if (isOxlintEntry(rule)) return await oxlint.replayedText(file, ruleOfEntry(rule), text);
      const fixer = eslintOf(rule);
      if (fixer.kind !== 'ok') return fixer;
      const linted = await lintedOutput(fixer.value, text, path.join(root, file));
      if (linted.kind !== 'ok') return linted;
      return formatText(configRoot, file, linted.value ?? text);
    },
  };
}
