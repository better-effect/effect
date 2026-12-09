import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { airlockSync, err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { SweepError } from '../sweep-error.ts';

export const OXLINT_SUFFIX = ' (oxlint --fix-suggestions)';
export const OXLINT_CONFIG_FILE = '.oxlintrc.json';
export const OXLINT_CONFIG_FLAG = '--config';
export const OXLINT_ISOLATE_FLAG = '--disable-nested-config';
export const OXLINT_FIX_FLAG = '--fix-suggestions';
export const OXLINT_PRINT_FLAG = '--print-config';
export const OXLINT_EXIT_CLEAN = 0;
export const OXLINT_EXIT_FINDINGS = 1;
export const OXLINT_OUTPUT_LIMIT = 67_108_864;
export const OXLINT_SCRATCH_PREFIX = 'oxlint-sweep-';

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

export const oxlintBin = (): string =>
  path.join(
    path.dirname(createRequire(import.meta.url).resolve('oxlint/package.json')),
    'bin/oxlint',
  );

export const isOxlintEntry = (entry: string): boolean => entry.endsWith(OXLINT_SUFFIX);

export const ruleOfEntry = (entry: string): string =>
  isOxlintEntry(entry) ? entry.slice(0, -OXLINT_SUFFIX.length) : entry;

async function settledWork<T>(work: () => Result<T, SweepError>): Promise<Result<T, SweepError>> {
  const guarded = airlockSync(work, (thrown) => new SweepError({ message: errorMessage(thrown) }));
  return await Promise.resolve(guarded.kind === 'ok' ? guarded.value : guarded);
}

function oxlint(folder: string, args: readonly string[]): SpawnSyncReturns<string> {
  return spawnSync(execPath, [oxlintBin(), OXLINT_CONFIG_FLAG, OXLINT_CONFIG_FILE, ...args], {
    cwd: folder,
    encoding: 'utf8',
    maxBuffer: OXLINT_OUTPUT_LIMIT,
  });
}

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

function printedConfig(root: string): Result<unknown, SweepError> {
  const printed = oxlint(root, [OXLINT_PRINT_FLAG]);
  if (printed.status !== OXLINT_EXIT_CLEAN) {
    return err(
      new SweepError({
        message: `oxlint cannot read ${OXLINT_CONFIG_FILE}: ${printed.stdout}${printed.stderr}`,
      }),
    );
  }
  const value: unknown = JSON.parse(printed.stdout);
  return ok(value);
}

function fixedText(file: string, config: RuleConfig, text: string): Result<string, SweepError> {
  const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), OXLINT_SCRATCH_PREFIX)));
  try {
    const target = path.resolve(scratch, file);
    if (!target.startsWith(`${scratch}${path.sep}`)) {
      return err(new SweepError({ message: `${file} is outside the repository` }));
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
    writeFileSync(path.join(scratch, OXLINT_CONFIG_FILE), JSON.stringify(config));
    const run = oxlint(scratch, [
      OXLINT_ISOLATE_FLAG,
      OXLINT_FIX_FLAG,
      path.relative(scratch, target),
    ]);
    return run.status === OXLINT_EXIT_CLEAN || run.status === OXLINT_EXIT_FINDINGS
      ? ok(readFileSync(target, 'utf8'))
      : err(new SweepError({ message: `oxlint cannot replay ${file}: ${run.stderr}` }));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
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
    hasReplay: async (rule) =>
      await settledWork(() => {
        const config = configOf(rule);
        return config.kind === 'ok' ? ok(carriesRule(config.value, rule)) : config;
      }),
    replayedText: async (file, rule, text) =>
      await settledWork(() => {
        const config = configOf(rule);
        if (config.kind !== 'ok') return config;
        const fixed = fixedText(file, config.value, text);
        return fixed.kind === 'ok' && fixed.value !== text ? format(file, fixed.value) : fixed;
      }),
  };
}
