import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { panic, settleSync } from '@better-effect/kernel';
import { describe, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { RuleTester as EslintRuleTester } from 'eslint';
import type { ESLint, Rule } from 'eslint';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import tseslint from 'typescript-eslint';
import { isRecord } from '../src/kit/ast.ts';
import type { YagniRule } from '../src/kit/create-rule.ts';

export const TYPED_FIXTURE_DIR: string = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'typed',
);

type OptionValue =
  | string
  | number
  | boolean
  | null
  | OptionValue[]
  | { [key: string]: OptionValue };

type PlaceholderValue = string | number | bigint | boolean | null | undefined;

export interface ValidCase {
  readonly name?: string;
  readonly code: string;
  readonly options?: unknown[];
  readonly filename?: string;
}

export interface InvalidCase extends ValidCase {
  readonly errors: readonly {
    readonly messageId: string;
    readonly data?: Record<string, unknown>;
  }[];
  readonly output?: string | null;
  readonly followUp?: boolean;
}

export interface RuleCases {
  readonly valid: readonly ValidCase[];
  readonly invalid: readonly InvalidCase[];
}

export interface RunOptions {
  readonly hosts: readonly ('eslint' | 'oxlint')[];
  readonly typed?: boolean;
  readonly cwd?: string;
}

export function isRuleModule(value: unknown): value is Rule.RuleModule {
  return isRecord(value) && typeof value['create'] === 'function';
}

function isRuleMap(value: unknown): value is Readonly<Record<string, Rule.RuleModule>> {
  return isRecord(value) && Object.values(value).every(isRuleModule);
}

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return isRecord(value) && isRuleMap(value['rules']);
}

export function rulesOf(plugin: unknown): Readonly<Record<string, Rule.RuleModule>> {
  assert(isRecord(plugin) && isRuleMap(plugin['rules']), 'the plugin holds no map of rule objects');
  return plugin['rules'];
}

export function ruleOf(plugin: unknown, name: string): Rule.RuleModule {
  const rule: unknown = rulesOf(plugin)[name];
  assert(isRuleModule(rule), `the plugin has no rule object named ${name}`);
  return rule;
}

function hasReadOnlyMessage(value: unknown): value is Error {
  return (
    value instanceof Error && Object.getOwnPropertyDescriptor(value, 'message')?.writable === false
  );
}

function writableErrorOf(thrown: unknown): unknown {
  if (!hasReadOnlyMessage(thrown)) return thrown;
  return new Error(`${thrown.name}: ${thrown.message}`, { cause: thrown });
}

function withReadableThrow(rule: Rule.RuleModule): Rule.RuleModule {
  return {
    ...rule,
    create(context) {
      const created = settleSync(() => rule.create(context));
      return created.kind === 'ok' ? created.value : panic(writableErrorOf(created.defect));
    },
  };
}

export function eslintRuleOf(name: string, rule: YagniRule): Rule.RuleModule {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-harness' },
    rules: { [name]: rule },
  });
  return withReadableThrow(ruleOf(plugin, name));
}

export function eslintPluginOf(plugin: unknown): ESLint.Plugin {
  assert(isEslintPlugin(plugin), 'the plugin is not an object of rule objects');
  return plugin;
}

const REGRESSION_TAG = '[regression]';

function idempotentName(entry: InvalidCase): string {
  const source = entry.name ?? entry.code;
  const name = `idempotent: output of ${source}`;
  return source.includes(REGRESSION_TAG) ? name : `${REGRESSION_TAG} ${name}`;
}

export function withIdempotency(cases: RuleCases): { valid: ValidCase[]; invalid: InvalidCase[] } {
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
      name: idempotentName(entry),
      code: entry.output,
      ...(entry.options === undefined ? {} : { options: entry.options }),
      ...(entry.filename === undefined ? {} : { filename: entry.filename }),
    });
  }
  return { valid, invalid: [...cases.invalid] };
}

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
      if (compat?.create === undefined) return {};
      return compat.create(context);
    },
  };
}

function typedFilename(candidate: { readonly filename?: string }): string {
  return candidate.filename ?? join(TYPED_FIXTURE_DIR, 'file.ts');
}

const SCALAR_TYPES: readonly string[] = ['string', 'number', 'boolean'];

function isOptionValue(value: unknown): value is OptionValue {
  if (value === null || SCALAR_TYPES.includes(typeof value)) return true;
  if (Array.isArray(value)) return value.every(isOptionValue);
  return isRecord(value) && Object.values(value).every(isOptionValue);
}

function isPlaceholderValue(value: unknown): value is PlaceholderValue {
  return (
    value === undefined || value === null || [...SCALAR_TYPES, 'bigint'].includes(typeof value)
  );
}

function optionListOf(options: unknown[]): OptionValue[] {
  const list = options.filter(isOptionValue);
  assert.equal(list.length, options.length, 'an option of the case is not JSON data');
  return list;
}

function placeholderOf(data: Record<string, unknown>): Record<string, PlaceholderValue> {
  const entries = Object.entries(data);
  const checked = entries.filter((entry): entry is [string, PlaceholderValue] =>
    isPlaceholderValue(entry[1]),
  );
  assert.equal(checked.length, entries.length, 'a data value of the case is no placeholder value');
  return Object.fromEntries(checked);
}

interface HostValid {
  readonly name?: string;
  readonly code: string;
  readonly options?: OptionValue[];
  readonly filename?: string;
}

interface HostInvalid extends HostValid {
  readonly errors: {
    readonly messageId: string;
    readonly data?: Record<string, PlaceholderValue>;
  }[];
  readonly output?: string | null;
}

export function validForHost(entry: ValidCase): HostValid {
  const { options, ...rest } = entry;
  return { ...rest, ...(options === undefined ? {} : { options: optionListOf(options) }) };
}

export function forHost(entry: InvalidCase): HostInvalid {
  return {
    code: entry.code,
    errors: entry.errors.map((error) => {
      const { data, ...rest } = error;
      return { ...rest, ...(data === undefined ? {} : { data: placeholderOf(data) }) };
    }),
    ...(entry.name === undefined ? {} : { name: entry.name }),
    ...(entry.options === undefined ? {} : { options: optionListOf(entry.options) }),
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
    const eslintRule = eslintRuleOf(name, rule);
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
    tester.run(`${name} (eslint)`, eslintRule, {
      valid: valid.map((entry) =>
        validForHost(typed ? { ...entry, filename: typedFilename(entry) } : entry),
      ),
      invalid: invalid.map((entry) =>
        forHost(typed ? { ...entry, filename: typedFilename(entry) } : entry),
      ),
    });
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
    tester.run(`${name} (oxlint)`, rule, {
      valid: valid.map(validForHost),
      invalid: invalid.map(forHost),
    });
  }
}
