import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import { ruleOf, runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEAD = "import { Schema } from 'effect';";
const withHead = (...rows: string[]): string => lines(HEAD, ...rows);

const checkOf = (type: string, fn: string): string =>
  lines(
    `z.check<${type}>((ctx) => {`,
    `  const message = (${fn})(ctx.value);`,
    "  if (typeof message === 'string') {",
    "    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });",
    '  }',
    '})',
  );

const HTTP_BODY = lines(
  '(value) => {',
  '  if (!URL.canParse(value)) {',
  "    return 'url must be a valid http/https URL';",
  '  }',
  "  return value.startsWith('http') || 'url must be a valid http/https URL';",
  '}',
);
const HTTP_BODY_TYPED = HTTP_BODY.replace('(value) =>', '(value: string) =>');

const TIMESTAMP_BODY = lines(
  '(value) => {',
  '  const timestamp = new Date(value);',
  "  return !Number.isNaN(timestamp.getTime()) || 'timestamp must be a valid timestamp';",
  '}',
);
const TIMESTAMP_BODY_TYPED = TIMESTAMP_BODY.replace('(value) =>', '(value: string) =>');

const EMAIL_BODY = lines('(value) => {', "  return value.includes('@') || 'Invalid email';", '}');
const EMAIL_BODY_TYPED = EMAIL_BODY.replace('(value) =>', '(value: string) =>');

const valid: ValidCase[] = [
  {
    name: '[migrate-schema] a filter that returns a literal message stays on the refine path and is not touched again (exceptional)',
    code: lines(
      "import * as z from 'zod/mini';",
      "const isHttps = z.refine<string>((value) => value.startsWith('https://'), { error: 'Must be https' });",
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-schema] a block body with an early return and a final condition or message',
    code: withHead(`const isHttpUrl = Schema.makeFilter<string>(${HTTP_BODY});`),
    errors: [report('autoFilterCheckThrows')],
    output: withHead(`const isHttpUrl = ${checkOf('string', HTTP_BODY_TYPED)};`),
  },
  {
    name: '[migrate-schema] a block body with a declaration before the final return',
    code: withHead(`const isTimestamp = Schema.makeFilter<string>(${TIMESTAMP_BODY});`),
    errors: [report('autoFilterCheckThrows')],
    output: withHead(`const isTimestamp = ${checkOf('string', TIMESTAMP_BODY_TYPED)};`),
  },
  {
    name: '[migrate-schema] a message computed from the value with a template literal',
    code: withHead(
      'const shortEnough = Schema.makeFilter<string>((value) => value.length <= 10 || `Too long: ${value.length} characters`);',
    ),
    errors: [report('autoFilterCheck')],
    output: withHead(
      `const shortEnough = ${checkOf('string', '(value: string) => value.length <= 10 || `Too long: ${value.length} characters`')};`,
    ),
  },
  {
    name: '[migrate-schema] a conditional that returns true or a concatenated message, with a typed parameter',
    code: withHead(
      "const notBlank = Schema.makeFilter<string>((value: string) => (value.trim() !== '' ? true : 'Field ' + 'is blank'));",
    ),
    errors: [report('autoFilterCheck')],
    output: withHead(
      `const notBlank = ${checkOf('string', "(value: string) => (value.trim() !== '' ? true : 'Field ' + 'is blank')")};`,
    ),
  },
  {
    name: '[migrate-schema] the filter is used in a check chain and stays one expression',
    code: withHead(`const Email = Schema.String.check(Schema.makeFilter<string>(${EMAIL_BODY}));`),
    errors: [report('autoString'), report('autoFilterCheck')],
    output: withHead(`const Email = z.string().check(${checkOf('string', EMAIL_BODY_TYPED)});`),
  },
  {
    name: '[migrate-schema] the missing-key text equals the type text, so no callback is written',
    code: withHead(
      'const Message = Schema.String.annotate({ message: "Message is required" }).annotateKey({ messageMissingKey: \'Message is required\' });',
    ),
    errors: [report('autoMissingKey')],
    output: withHead('const Message = z.string({ error: "Message is required" });'),
  },
  {
    name: '[migrate-schema] the missing-key text differs from the type text, so the callback stays',
    code: withHead(
      "const Email = Schema.String.annotate({ message: 'Invalid email' }).annotateKey({ messageMissingKey: 'Missing email' });",
    ),
    errors: [report('autoMissingKey')],
    output: withHead(
      "const Email = z.string({ error: (issue) => (issue.input === undefined ? 'Missing email' : 'Invalid email') });",
    ),
  },
  {
    name: '[migrate-schema] a block that returns a value of unknown type (exceptional)',
    code: withHead(
      lines(
        'const checked = Schema.makeFilter<string>((value) => {',
        "  if (value === '') {",
        "    return 'empty';",
        '  }',
        '  return describe(value);',
        '});',
      ),
    ),
    errors: [report('fallbackFilterThrows')],
    output: null,
  },
  {
    name: '[migrate-schema] a function that can return false (exceptional)',
    code: withHead(
      lines(
        'const positive = Schema.makeFilter<number>((value) => {',
        '  if (value > 0) {',
        '    return true;',
        '  }',
        '  return false;',
        '});',
      ),
    ),
    errors: [report('fallbackFilter')],
    output: null,
  },
  {
    name: '[migrate-schema] a block body whose parameter cannot be typed (exceptional)',
    code: withHead(
      lines(
        'const untyped = Schema.makeFilter((value) => {',
        "  return value !== '' || 'empty';",
        '});',
      ),
    ),
    errors: [report('fallbackFilter')],
    output: null,
  },
];

const leftInPlace = (name: string, messageId: string, declaration: string): InvalidCase => ({
  name,
  code: withHead(declaration),
  errors: [report(messageId)],
  output: null,
});

const SHADOWING_BODY =
  "(value) => { const message = value.trim(); const ctx = message !== ''; return ctx || 'empty'; }";
const SHADOWING_BODY_TYPED = SHADOWING_BODY.replace('(value) =>', '(value: string) =>');

const reviewCases: InvalidCase[] = [
  leftInPlace(
    '[migrate-schema] [FG-01] F1: an async filter with a condition or message is left in place',
    'fallbackFilterAsyncOrGenerator',
    "const check = Schema.makeFilter<string>(async (value) => value.length > 0 || 'empty');",
  ),
  leftInPlace(
    '[migrate-schema] [FG-02] F1: an async filter with a conditional body is left in place',
    'fallbackFilterAsyncOrGenerator',
    "const check = Schema.makeFilter<string>(async (value) => (value.length > 0 ? true : 'empty'));",
  ),
  leftInPlace(
    '[migrate-schema] [FG-03] F1: an async filter with a block body is left in place',
    'fallbackFilterAsyncOrGenerator',
    "const check = Schema.makeFilter<string>(async (value) => { return value.length > 0 || 'empty'; });",
  ),
  leftInPlace(
    '[migrate-schema] [FG-04] F1: a generator filter is left in place',
    'fallbackFilterAsyncOrGenerator',
    "const check = Schema.makeFilter<string>(function* (value) { return value.length > 0 || 'empty'; });",
  ),
  leftInPlace(
    '[migrate-schema] [FG-05] [regression] a filter that returns a promise is left in place',
    'fallbackFilterThrows',
    'const check = Schema.makeFilter<string>((value) => Promise.resolve(value.length > 0));',
  ),
  {
    name: '[migrate-schema] [FG-06] [regression] F2: the wrapper takes other names when the filter uses ctx and message',
    code: withHead(`const check = Schema.makeFilter<string>(${SHADOWING_BODY});`),
    errors: [report('autoFilterCheck')],
    output: withHead(
      'const check = z.check<string>((ctx2) => {',
      `  const message2 = (${SHADOWING_BODY_TYPED})(ctx2.value);`,
      "  if (typeof message2 === 'string') {",
      "    ctx2.issues.push({ code: 'custom', input: ctx2.value, message: message2, continue: true });",
      '  }',
      '});',
    ),
  },
  leftInPlace(
    '[migrate-schema] [FG-07] [regression] F4: an annotated parameter without a type argument is left in place',
    'fallbackFilter',
    "const check = Schema.makeFilter((value: string) => { return value.length > 0 || 'empty'; });",
  ),
  leftInPlace(
    '[migrate-schema] [FG-09] an async function expression is left in place',
    'fallbackFilterAsyncOrGenerator',
    "const check = Schema.makeFilter<string>(async function (value) { return value.length > 0 || 'empty'; });",
  ),
  leftInPlace(
    '[migrate-schema] [FG-10] an async generator filter is left in place',
    'fallbackFilterAsyncOrGenerator',
    "const check = Schema.makeFilter<string>(async function* (value) { return value.length > 0 || 'empty'; });",
  ),
  leftInPlace(
    '[migrate-schema] [FG-11] an async filter with a second argument is left in place',
    'fallbackFilterAsyncOrGenerator',
    "const check = Schema.makeFilter<string>(async (value) => value.length > 0, { title: 'filled' });",
  ),
  leftInPlace(
    '[migrate-schema] [FG-12] [regression] a synchronous filter that holds an async function keeps its message',
    'fallbackFilterThrows',
    'const check = Schema.makeFilter<string>((value) => { const load = async () => value; return describe(load); });',
  ),
];

runRuleCases(
  'migrate-schema-filter',
  migrateSchemaRule,
  { valid, invalid: [...invalid, ...reviewCases] },
  { hosts: ['eslint', 'oxlint'] },
);

function fixToFixpoint(code: string): {
  readonly output: string;
  readonly left: readonly string[];
} {
  const rules = [
    ['migrate-schema', migrateSchemaRule],
    ['migrate-imports', migrateImportsRule],
  ] as const;
  const ruleSet: Record<string, Rule.RuleModule> = {};
  for (const [name, rule] of rules) {
    const compat = eslintCompatPlugin({
      meta: { name: 'better-effect-lint-migrate-schema-filter' },
      rules: { [name]: rule },
    });
    ruleSet[name] = ruleOf(compat, name);
  }
  const result = new Linter().verifyAndFix(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { h: { rules: ruleSet } },
        rules: Object.fromEntries(rules.map(([name]) => [`h/${name}`, 'error'])),
      },
    ],
    { filename: 'src/validation.ts' },
  );
  return {
    output: result.output,
    left: result.messages.map((message) => message.messageId ?? message.message),
  };
}

const WHOLE_SOURCE = lines(
  "import * as Schema from 'effect/Schema';",
  '',
  `const isHttpUrl = Schema.makeFilter<string>(${HTTP_BODY});`,
  '',
  'export const Request = Schema.Struct({',
  "  message: Schema.String.annotate({ message: 'Message is required' }).annotateKey({ messageMissingKey: 'Message is required' }),",
  '  url: Schema.optionalKey(Schema.String.check(isHttpUrl)),',
  '});',
  '',
);

const WHOLE_EXPECTED = lines(
  "import { z } from 'zod/mini';",
  '',
  `const isHttpUrl = ${checkOf('string', HTTP_BODY_TYPED)};`,
  '',
  'export const Request = z.object({',
  "  message: z.string({ error: 'Message is required' }),",
  '  url: z.optional(z.string().check(isHttpUrl)),',
  '});',
  '',
);

describe('migrate-schema filters with migrate-imports on a whole module (T-1597)', () => {
  it('[migrate-schema] a validation module with a block filter and an equal missing-key text is migrated in repeated passes', () => {
    const result = fixToFixpoint(WHOLE_SOURCE);
    expect(result.output).toBe(WHOLE_EXPECTED);
    expect(result.left).toStrictEqual([]);
  });
});
