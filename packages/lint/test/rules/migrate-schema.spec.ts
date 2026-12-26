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
const HEAD_ISSUE = "import { Schema, SchemaIssue } from 'effect';";
const withHead = (...rows: string[]): string => lines(HEAD, ...rows);
const withIssueHead = (...rows: string[]): string => lines(HEAD_ISSUE, ...rows);

const valid: ValidCase[] = [
  { name: '[migrate-schema] a file without Effect Schema', code: 'export const a = 1;' },
  {
    name: '[migrate-schema] a file already on zod/mini',
    code: lines("import * as z from 'zod/mini';", 'const Req = z.object({ id: z.string() });'),
  },
  {
    name: '[migrate-schema] a Schema that is not from effect',
    code: lines('const Schema = { String: 1 };', 'export const a = Schema.String;'),
  },
  {
    name: '[migrate-schema] a call that is already decode',
    code: lines(
      "import { decode } from '@better-effect/schema';",
      'export const run = decode(Req)(payload);',
    ),
  },
  {
    name: '[migrate-schema] a type query, an annotate and an issue read on values that are not schemas (exceptional)',
    code: withHead(
      'type T = typeof Other.Type;',
      "export const x = something.annotate({ message: 'm' });",
      'export const f = (error: Other) => error.issue;',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-schema] struct and string',
    code: withHead('const Req = Schema.Struct({ id: Schema.String });'),
    errors: [report('autoStruct'), report('autoString')],
    output: withHead('const Req = z.object({ id: z.string() });'),
  },
  {
    name: '[migrate-schema] a namespace import of effect/Schema under another name',
    code: lines("import * as S from 'effect/Schema';", 'const Name = S.String;'),
    errors: [report('autoString')],
    output: lines("import * as S from 'effect/Schema';", 'const Name = z.string();'),
  },
  {
    name: '[migrate-schema] an optional key',
    code: withHead('const Req = Schema.Struct({ note: Schema.optionalKey(Schema.String) });'),
    errors: [report('autoStruct'), report('autoOptionalKey'), report('autoString')],
    output: withHead('const Req = z.object({ note: z.optional(z.string()) });'),
  },
  {
    name: '[migrate-schema] a message on a primitive',
    code: withHead("const Name = Schema.String.annotate({ message: 'Name must be text' });"),
    errors: [report('autoAnnotate')],
    output: withHead("const Name = z.string({ error: 'Name must be text' });"),
  },
  {
    name: '[migrate-schema] a message on a struct goes to the second argument of z.object',
    code: withHead(
      "const Req = Schema.Struct({ a: aField }).annotate({ message: 'Invalid payload' });",
    ),
    errors: [report('autoAnnotate')],
    output: withHead("const Req = z.object({ a: aField }, { error: 'Invalid payload' });"),
  },
  {
    name: '[migrate-schema] [D-S4-09] a message for the type and a message for the missing key',
    code: withHead(
      "const Name = Schema.String.annotate({ message: 'Name must be text' }).annotateKey({ messageMissingKey: 'Name is required' });",
    ),
    errors: [report('autoMissingKey')],
    output: withHead(
      "const Name = z.string({ error: (issue) => (issue.input === undefined ? 'Name is required' : 'Name must be text') });",
    ),
  },
  {
    name: '[migrate-schema] [D-S4-09] a message for the missing key only keeps the default type message',
    code: withHead(
      "const Name = Schema.String.annotateKey({ messageMissingKey: 'Name is required' });",
    ),
    errors: [report('autoMissingKey')],
    output: withHead(
      "const Name = z.string({ error: (issue) => (issue.input === undefined ? 'Name is required' : undefined) });",
    ),
  },
  {
    name: '[migrate-schema] a non-empty check with a message',
    code: withHead(
      "const Name = Schema.String.check(Schema.isNonEmpty({ message: 'Name is required' }));",
    ),
    errors: [report('autoString'), report('autoNonEmpty')],
    output: withHead(
      "const Name = z.string().check(z.minLength(1, { error: 'Name is required' }));",
    ),
  },
  {
    name: '[migrate-schema] a non-empty check without a message',
    code: withHead('const Name = Schema.String.check(Schema.isNonEmpty());'),
    errors: [report('autoString'), report('autoNonEmpty')],
    output: withHead('const Name = z.string().check(z.minLength(1));'),
  },
  {
    name: '[migrate-schema] a filter that returns a condition or a literal message',
    code: withHead(
      "const isHttps = Schema.makeFilter<string>((value) => value.startsWith('https://') || 'Must be https');",
    ),
    errors: [report('autoFilter')],
    output: withHead(
      "const isHttps = z.refine<string>((value) => value.startsWith('https://'), { error: 'Must be https' });",
    ),
  },
  {
    name: '[migrate-schema] a filter written as a conditional that returns true or a literal message',
    code: withHead(
      "const notEmpty = Schema.makeFilter<string>((value) => (value.length > 0 ? true : 'Must not be empty'));",
    ),
    errors: [report('autoFilter')],
    output: withHead(
      "const notEmpty = z.refine<string>((value) => value.length > 0, { error: 'Must not be empty' });",
    ),
  },
  {
    name: '[migrate-schema] the decoded and the encoded type of a schema declared in the file',
    code: withHead(
      'const Req = Schema.Struct({ a: aField });',
      'type Wire = typeof Req.Encoded;',
      'type Domain = typeof Req.Type;',
    ),
    errors: [report('autoStruct'), report('autoSchemaType'), report('autoSchemaType')],
    output: withHead(
      'const Req = z.object({ a: aField });',
      'type Wire = z.input<typeof Req>;',
      'type Domain = z.infer<typeof Req>;',
    ),
  },
  {
    name: '[migrate-schema] decoding unknown input, partially applied and fully applied',
    code: withHead(
      'const decodeReq = Schema.decodeUnknownEffect(Req);',
      'const decoded = Schema.decodeUnknownEffect(Req)(payload);',
    ),
    errors: [report('autoDecode'), report('autoDecode')],
    output: withHead('const decodeReq = decode(Req);', 'const decoded = decode(Req)(payload);'),
  },
  {
    name: '[migrate-schema] the schema error type and its issue field',
    code: withHead(
      'const toBad = (error: Schema.SchemaError) => ({ message: error.message, issue: error.issue });',
    ),
    errors: [report('autoSchemaError'), report('autoErrorIssues')],
    output: withHead(
      'const toBad = (error: ParseError) => ({ message: error.message, issue: error.issues });',
    ),
  },
  {
    name: '[migrate-schema] the first issue message through the standard-schema formatter',
    code: withIssueHead(
      'const format = SchemaIssue.makeFormatterStandardSchemaV1();',
      'export const first = (error: Schema.SchemaError) => format(error.issue).issues[0]?.message;',
    ),
    errors: [report('autoIssueFormatter'), report('autoSchemaError'), report('autoIssueRead')],
    output: withIssueHead('export const first = (error: ParseError) => error.issues[0]?.message;'),
  },
  {
    name: '[migrate-schema] any other use of the formatter becomes formatIssues with the input flag and a warning comment',
    code: withIssueHead(
      'const format = SchemaIssue.makeFormatterStandardSchemaV1();',
      'export const describe = (error: Schema.SchemaError) => format(error.issue);',
    ),
    errors: [report('autoIssueFormatter'), report('autoSchemaError'), report('autoIssueFormat')],
    output: withIssueHead(
      'export const describe = (error: ParseError) => formatIssues(error.issues, { includeInput: true }) /* may expose rejected input, e.g. secrets */;',
    ),
  },
  {
    name: '[migrate-schema] an annotation other than a message has no counterpart (exceptional)',
    code: withHead("const Name = Schema.String.annotate({ title: 'Name' });"),
    errors: [report('fallbackAnnotate')],
    output: null,
  },
  {
    name: '[migrate-schema] a filter that builds its message at run time (exceptional)',
    code: withHead(
      'const check = Schema.makeFilter<string>((value) => test(value) || describe(value));',
    ),
    errors: [report('fallbackFilterThrows')],
    output: null,
  },
  {
    name: '[migrate-schema] a parse that throws (exceptional)',
    code: withHead('const value = Schema.decodeUnknownSync(Req)(payload);'),
    errors: [report('fallbackDecodeSync')],
    output: null,
  },
  {
    name: '[migrate-schema] a formatter used as a value (exceptional)',
    code: withIssueHead(
      'const format = SchemaIssue.makeFormatterStandardSchemaV1();',
      'export const all = [format];',
    ),
    errors: [report('fallbackIssueFormatter')],
    output: null,
  },
  {
    name: '[migrate-schema] transformations, classes, brands and tagged structs (exceptional)',
    code: withHead(
      'const A = Schema.decodeTo(B, t);',
      'const C = Schema.encodeTo(B, t);',
      'const D = Schema.transform(B, E, t);',
      "class Req extends Schema.Class<Req>('Req')({ a: aField }) {}",
      "const F = Schema.TaggedStruct('F', { a: aField });",
      "const G = Schema.String.pipe(Schema.brand('G'));",
    ),
    errors: Array.from({ length: 6 }, () => report('fallbackTransform')),
    output: null,
  },
];

runRuleCases(
  'migrate-schema',
  migrateSchemaRule,
  { valid, invalid },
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
      meta: { name: 'better-effect-lint-migrate-schema' },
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

const WORKER_SOURCE = lines(
  "import * as Schema from 'effect/Schema';",
  "import * as SchemaIssue from 'effect/SchemaIssue';",
  '',
  'const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();',
  "const isHttpUrl = Schema.makeFilter<string>((value) => value.startsWith('https://') || 'Link must start with https://');",
  '',
  'export const FeedbackRequest = Schema.Struct({',
  "  message: Schema.String.annotate({ message: 'Message must be text' })",
  "    .annotateKey({ messageMissingKey: 'Message is required' })",
  "    .check(Schema.isNonEmpty({ message: 'Message cannot be empty' })),",
  '  link: Schema.optionalKey(Schema.String.check(isHttpUrl)),',
  "}).annotate({ message: 'Invalid feedback payload' });",
  '',
  'export type FeedbackRequest = typeof FeedbackRequest.Type;',
  '',
  'export const decodeFeedbackRequest = Schema.decodeUnknownEffect(FeedbackRequest);',
  '',
  'export const firstMessage = (error: Schema.SchemaError): string =>',
  '  formatIssue(error.issue).issues[0]?.message ?? error.message;',
  '',
);

const WORKER_EXPECTED = lines(
  "import type { ParseError } from '@better-effect/schema';",
  "import { decode } from '@better-effect/schema';",
  "import { z } from 'zod/mini';",
  '',
  "const isHttpUrl = z.refine<string>((value) => value.startsWith('https://'), { error: 'Link must start with https://' });",
  '',
  'export const FeedbackRequest = z.object({',
  "  message: z.string({ error: (issue) => (issue.input === undefined ? 'Message is required' : 'Message must be text') })",
  "    .check(z.minLength(1, { error: 'Message cannot be empty' })),",
  '  link: z.optional(z.string().check(isHttpUrl)),',
  "}, { error: 'Invalid feedback payload' });",
  '',
  'export type FeedbackRequest = z.infer<typeof FeedbackRequest>;',
  '',
  'export const decodeFeedbackRequest = decode(FeedbackRequest);',
  '',
  'export const firstMessage = (error: ParseError): string =>',
  '  error.issues[0]?.message ?? error.message;',
  '',
);

describe('migrate-schema with migrate-imports on a whole module (T-1505)', () => {
  it('[migrate-schema] the validation module of a feedback worker is migrated in repeated passes', () => {
    const result = fixToFixpoint(WORKER_SOURCE);
    expect(result.output).toBe(WORKER_EXPECTED);
    expect(result.left).toStrictEqual([]);
  });

  it('[MCL-24] a Model.Class file ends on zod/mini with no effect import @DL-134', () => {
    const result = fixToFixpoint(
      lines(
        HEAD,
        "import { Model } from 'effect/unstable/schema';",
        '',
        "export class User extends Model.Class<User>('User')({ id: Schema.String }) {}",
        '',
      ),
    );
    expect(result.output).toBe(
      lines(
        "import { z } from 'zod/mini';",
        '',
        'export const User = z.object({ id: z.string() });',
        'export type User = z.infer<typeof User>;',
        'export const UserInsert = User;',
        'export const UserUpdate = User;',
        'export const UserJson = User;',
        '',
      ),
    );
    expect(result.left).toEqual([]);
  });
});
