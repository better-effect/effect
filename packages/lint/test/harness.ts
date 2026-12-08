import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { RuleTester as EslintRuleTester } from 'eslint';
import type { Rule } from 'eslint';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../src/kit/create-rule.ts';

export const TYPED_FIXTURE_DIR: string = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'typed',
);

export interface ValidCase {
  readonly name?: string;
  readonly code: string;
  readonly options?: unknown[];
  readonly filename?: string;
}

export interface InvalidCase extends ValidCase {
  readonly errors: ReadonlyArray<{
    readonly messageId: string;
    readonly data?: Record<string, unknown>;
  }>;
  readonly output?: string | null;
  readonly followUp?: boolean;
}

export interface RuleCases {
  readonly valid: readonly ValidCase[];
  readonly invalid: readonly InvalidCase[];
}

export interface RunOptions {
  readonly hosts: ReadonlyArray<'eslint' | 'oxlint'>;
  readonly typed?: boolean;
  readonly cwd?: string;
}

function withIdempotency(cases: RuleCases): { valid: ValidCase[]; invalid: InvalidCase[] } {
  const valid: ValidCase[] = [];
  const seen = new Set<string>();
  const add = (candidate: ValidCase): void => {
    const key = JSON.stringify([candidate.code, candidate.options, candidate.filename]);
    if (seen.has(key)) return;
    seen.add(key);
    valid.push(candidate);
  };
  for (const entry of cases.valid) add(entry);
  for (const entry of cases.invalid) {
    if (typeof entry.output !== 'string' || entry.followUp === true || entry.output === entry.code)
      continue;
    add({
      name: `idempotent: output of ${entry.name ?? entry.code}`,
      code: entry.output,
      ...(entry.options === undefined ? {} : { options: entry.options }),
      ...(entry.filename === undefined ? {} : { filename: entry.filename }),
    });
  }
  return { valid, invalid: [...cases.invalid] };
}

export const isRuleModule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' && value !== null && 'create' in value;

type EslintSuite = Parameters<EslintRuleTester['run']>[2];
type OxlintSuite = Parameters<OxlintRuleTester['run']>[2];

const isSuiteLike = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && 'valid' in value && 'invalid' in value;
const isEslintSuite = (value: unknown): value is EslintSuite => isSuiteLike(value);
const isOxlintSuite = (value: unknown): value is OxlintSuite => isSuiteLike(value);

function freshPerFile(name: string, make: () => YagniRule): YagniRule {
  const { meta } = make();
  return {
    ...(meta === undefined ? {} : { meta }),
    create(context) {
      const plugin = eslintCompatPlugin({
        meta: { name: 'better-effect-lint-fresh' },
        rules: { [name]: make() },
      });
      const compat = plugin.rules[name];
      if (compat === undefined || compat.create === undefined) return {};
      return compat.create(context);
    },
  };
}

function typedFilename(candidate: { readonly filename?: string }): string {
  return candidate.filename ?? join(TYPED_FIXTURE_DIR, 'file.ts');
}

function forHost(entry: InvalidCase): Omit<InvalidCase, 'followUp' | 'errors'> & {
  errors: InvalidCase['errors'][number][];
} {
  return {
    code: entry.code,
    errors: [...entry.errors],
    ...(entry.name === undefined ? {} : { name: entry.name }),
    ...(entry.options === undefined ? {} : { options: entry.options }),
    ...(entry.filename === undefined ? {} : { filename: entry.filename }),
    ...(entry.output === undefined ? {} : { output: entry.output }),
  };
}

export function runRuleCases(
  name: string,
  subject: YagniRule | (() => YagniRule),
  cases: RuleCases,
  options: RunOptions,
): void {
  const rule = typeof subject === 'function' ? freshPerFile(name, subject) : subject;
  const { valid, invalid } = withIdempotency(cases);
  const typed = options.typed === true;

  if (options.hosts.includes('eslint')) {
    EslintRuleTester.describe = describe;
    EslintRuleTester.it = it;
    EslintRuleTester.itOnly = it;
    const plugin = eslintCompatPlugin({
      meta: { name: 'better-effect-lint-harness' },
      rules: { [name]: rule },
    });
    const eslintRule = plugin.rules[name];
    assert(isRuleModule(eslintRule), `${name} has no create function`);
    const tester = new EslintRuleTester({
      languageOptions: {
        parser: tseslint.parser,
        ...(typed
          ? {
              parserOptions: {
                projectService: true,
                tsconfigRootDir: TYPED_FIXTURE_DIR,
              },
            }
          : {}),
      },
    });
    const suite: unknown = {
      valid: valid.map((entry) => (typed ? { ...entry, filename: typedFilename(entry) } : entry)),
      invalid: invalid.map((entry) => ({
        ...forHost(entry),
        ...(typed ? { filename: typedFilename(entry) } : {}),
      })),
    };
    assert(isEslintSuite(suite), 'the eslint suite has no valid and invalid lists');
    tester.run(`${name} (eslint)`, eslintRule, suite);
  }

  if (options.hosts.includes('oxlint') && !typed) {
    OxlintRuleTester.describe = describe;
    OxlintRuleTester.it = it;
    OxlintRuleTester.itOnly = it;
    const tester = new OxlintRuleTester({
      eslintCompat: true,
      languageOptions: { parserOptions: { lang: 'ts' } },
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    });
    const suite: unknown = { valid, invalid: invalid.map(forHost) };
    assert(isOxlintSuite(suite), 'the oxlint suite has no valid and invalid lists');
    tester.run(`${name} (oxlint)`, rule, suite);
  }
}
