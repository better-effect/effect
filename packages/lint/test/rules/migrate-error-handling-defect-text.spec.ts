import { panic } from '@better-effect/kernel';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '../../src/kit/ast.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { plugin } from '../../src/presets.ts';
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEAD = "import { Cause } from 'effect';";
const withHead = (...rows: string[]): string => lines(HEAD, ...rows);

const textOf = (x: string): string =>
  `${x} instanceof Error ? ${x}.stack ?? ${x}.message : String(${x})`;

const valid: ValidCase[] = [
  {
    name: '[migrate-error-handling] a Cause that is not from effect (exceptional)',
    code: lines(
      'const Cause = { pretty: (x: unknown) => String(x), die: (x: unknown) => x };',
      'export const a = (error: unknown) => Cause.pretty(Cause.die(error));',
    ),
  },
  {
    name: '[migrate-error-handling] a die that is not rendered is out of scope (exceptional)',
    code: withHead('export const b = (error: unknown) => Cause.die(error);'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-error-handling] the pretty text of a die of an identifier, as an object property value',
    code: withHead(
      'const toError = (error: unknown) => ({ message: Cause.pretty(Cause.die(error)) });',
    ),
    errors: [report('autoDefectText')],
    output: withHead(`const toError = (error: unknown) => ({ message: ${textOf('error')} });`),
  },
  {
    name: '[migrate-error-handling] a member chain of identifiers as the thrown value',
    code: withHead(
      'const text = (result: { defect: unknown }) => Cause.pretty(Cause.die(result.defect));',
    ),
    errors: [report('autoDefectText')],
    output: withHead(`const text = (result: { defect: unknown }) => ${textOf('result.defect')};`),
  },
  {
    name: '[migrate-error-handling] an operand of a binary operator gets parentheses',
    code: withHead("const line = (error: unknown) => 'defect: ' + Cause.pretty(Cause.die(error));"),
    errors: [report('autoDefectText')],
    output: withHead(`const line = (error: unknown) => 'defect: ' + (${textOf('error')});`),
  },
  {
    name: '[migrate-error-handling] a call argument and a template substitution need no parentheses',
    code: withHead(
      'console.error(Cause.pretty(Cause.die(error)));',
      'const note = `failed: ${Cause.pretty(Cause.die(error))}`;',
    ),
    errors: [report('autoDefectText'), report('autoDefectText')],
    output: withHead(
      `console.error(${textOf('error')});`,
      `const note = \`failed: \${${textOf('error')}}\`;`,
    ),
  },
  {
    name: '[migrate-error-handling] a namespace import of effect/Cause under another name',
    code: lines(
      "import * as C from 'effect/Cause';",
      'export const text = (error: unknown) => C.pretty(C.die(error));',
    ),
    errors: [report('autoDefectText')],
    output: lines(
      "import * as C from 'effect/Cause';",
      `export const text = (error: unknown) => ${textOf('error')};`,
    ),
  },
  {
    name: '[migrate-error-handling] the thrown value is a call, it would run three times (exceptional)',
    code: withHead('export const text = () => Cause.pretty(Cause.die(read()));'),
    errors: [report('fallbackCausePretty')],
    output: null,
  },
  {
    name: '[migrate-error-handling] a cause that is not a die of a simple value (exceptional)',
    code: withHead('export const text = (cause: Cause.Cause<unknown>) => Cause.pretty(cause);'),
    errors: [report('fallbackCausePretty')],
    output: null,
  },
];

runRuleCases(
  'migrate-error-handling-defect-text',
  migrateErrorHandlingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

function isRuleModule(value: unknown): value is Rule.RuleModule {
  return isRecord(value) && typeof value['create'] === 'function';
}

function fixToFixpoint(code: string): {
  readonly output: string;
  readonly left: readonly string[];
} {
  const names = ['migrate-error-handling', 'migrate-imports'] as const;
  const ruleSet: Record<string, Rule.RuleModule> = {};
  for (const name of names) {
    const rule = plugin.rules[name];
    if (rule === undefined) return panic(new Error(`no rule ${name}`));
    const compat = eslintCompatPlugin({
      meta: { name: 'better-effect-lint-migrate-error-handling-defect-text' },
      rules: { [name]: rule },
    });
    const compiled = compat.rules[name];
    if (!isRuleModule(compiled)) return panic(new Error(`rule ${name} did not compile`));
    ruleSet[name] = compiled;
  }
  const result = new Linter().verifyAndFix(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { h: { rules: ruleSet } },
        rules: Object.fromEntries(names.map((name) => [`h/${name}`, 'error'])),
      },
    ],
    { filename: 'src/errors.ts' },
  );
  return {
    output: result.output,
    left: result.messages.map((message) => message.messageId ?? message.message),
  };
}

const WHOLE_SOURCE = lines(
  "import * as Cause from 'effect/Cause';",
  '',
  'interface InternalServerError {',
  '  readonly message: string;',
  '}',
  '',
  'export const toInternalServerError = (error: unknown): InternalServerError => {',
  '  if (error instanceof Error) {',
  '    return { message: error.message };',
  '  }',
  '  return { message: Cause.pretty(Cause.die(error)) };',
  '};',
  '',
);

const WHOLE_EXPECTED = lines(
  'interface InternalServerError {',
  '  readonly message: string;',
  '}',
  '',
  'export const toInternalServerError = (error: unknown): InternalServerError => {',
  '  if (error instanceof Error) {',
  '    return { message: error.message };',
  '  }',
  `  return { message: ${textOf('error')} };`,
  '};',
  '',
);

describe('migrate-error-handling defect text with migrate-imports on a whole module (T-1597)', () => {
  it('[migrate-error-handling] the error helper of a feedback worker is migrated and loses its Cause import', () => {
    const result = fixToFixpoint(WHOLE_SOURCE);
    expect(result.output).toBe(WHOLE_EXPECTED);
    expect(result.left).toStrictEqual([]);
  });
});
