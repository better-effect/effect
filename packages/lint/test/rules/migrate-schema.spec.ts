/*
BDD source: ai-plans/bdd/lint/migrate-schema.feature.md, verbatim (only the comment terminator in the two block-comment examples is written `*\/` so this header stays one comment).

# Feature: yagni-effect/migrate-schema (packages/lint, src/rules/migrate-schema.ts)

Task T-1505 (session 4; gap G3 of the feedback-worker baseline T-1500; decisions DL-104, DL-106, D-32, ⚑ S4-09). Rule kind: migration. Mode: syntax. Fix: automatic where the shape is known; where it is not, the rule reports a fallback and leaves the code unchanged (DL-24). Rule name in configs: `@better-effect/migrate-schema`. Guide anchor `#rule-migrate-schema`.

Target: `zod/mini` for the schema values (`import * as z from 'zod/mini'`, the user-code convention, DL-104) and `@better-effect/schema` for decoding: `decode(schema)(input)` gives `Op<A, ParseError>` and a `ParseError` carries a flat `issues` array plus a `message` (D-32). The rule rewrites expressions only. Imports are owned by `migrate-imports` (D-YE-06): the second feature file `migrate-schema-imports.feature.md` pins what that rule does for the names introduced here.

Sources of the Effect forms: we write them ourselves, in the shapes of the feedback-worker (T-1500), never copied. A schema value is recognised through the bindings of the file: `import { Schema } from 'effect'`, `import * as Schema from 'effect/Schema'` (any local alias), likewise `SchemaIssue`.

One report per construct, at the construct. Fixes of different constructs never overlap, so one fix pass rewrites a whole expression tree. A method chain whose head is a schema value (`Schema.String.annotate(...).annotateKey(...)`) is reported once, at the chain, under the message of its last supported member (`autoAnnotate`, `autoMissingKey`); the head of such a chain gets no report of its own. A chain with a member the rule cannot map is reported once with `fallbackAnnotate` and left unchanged as a whole.

Message ids and texts (what is wrong, then Fix):
- `autoStruct`: "An Effect struct schema has a direct counterpart. Fix: `z.object({ ... })` from `zod/mini`."
- `autoString`: "An Effect string schema has a direct counterpart. Fix: `z.string()`."
- `autoOptionalKey`: "An optional key is an optional schema in the shape. Fix: `z.optional(schema)`."
- `autoAnnotate`: "A custom message is the `error` parameter of the schema. Fix: `z.string({ error: 'message' })`, or `z.object(shape, { error: 'message' })`."
- `autoMissingKey`: "A message for a missing key is an `error` callback that looks at the input. Fix: `z.string({ error: (issue) => (issue.input === undefined ? 'missing key message' : 'type message') })` (⚑ S4-09, default a)."
- `fallbackAnnotate`: "This annotation has no counterpart. Fix: keep the text in a comment, or write the schema by hand."
- `autoNonEmpty`: "A non-empty check is a minimum length of one. Fix: `z.minLength(1, { error: 'message' })`."
- `autoFilter`: "A filter that returns `true` or a message is a refinement. Fix: `z.refine<T>(test, { error: 'message' })`."
- `fallbackFilter`: "This filter builds its message at run time. Fix: write a `z.check` that pushes the issue by hand."
- `autoSchemaType`: "The decoded and encoded types come from the zod types. Fix: `z.infer<typeof S>` and `z.input<typeof S>`."
- `autoDecode`: "Decoding unknown input is `decode(schema)(input)`, an op that fails with `ParseError`. Fix: `decode(schema)` from `@better-effect/schema`."
- `fallbackDecodeSync`: "A parse that throws has no counterpart. Fix: `decode(schema)(input)` inside an op, then handle `ParseError`."
- `autoSchemaError`: "The schema error is `ParseError`. Fix: `ParseError` from `@better-effect/schema`."
- `autoErrorIssues`: "The parse error carries a flat list `issues`. Fix: read `error.issues`."
- `autoIssueFormatter`: "The standard-schema formatter is not needed, the issues are already flat. Fix: delete the formatter."
- `autoIssueRead`: "The first issue message is read from `issues` directly. Fix: `error.issues[0]?.message`."
- `autoIssueFormat`: "Formatting the whole issue list can expose the rejected input. Fix: `formatIssues(error.issues, { includeInput: true })` and check that the input is not secret (D-32). A report entry is written; the code is not marked deprecated."
- `fallbackIssueFormatter`: "This formatter is used as a value. Fix: call `formatIssues(issues)` by hand."
- `fallbackTransform`: "A transformation, class, brand or tagged struct has no automatic rewrite. Fix: write a `z.codec` (or keep a stub) and read the report entry (DL-104)."

Scoped decisions of this rule (defaults; only the expected text changes if the user decides otherwise):
- ⚑ S4-09: `annotateKey({ messageMissingKey })` becomes an `error` callback that checks `issue.input === undefined`; the alternatives (an object-level check, or a fallback) are not implemented.
- A `makeFilter` whose function returns `condition || 'literal'` or `condition ? true : 'literal'` becomes `z.refine`; any other body (a block, a computed message) is `fallbackFilter`.
- `typeof S.Type` / `typeof S.Encoded` are rewritten only where `S` is a const of the same file whose initialiser is rooted at an Effect Schema member (proof, like the failure-read rule). Likewise `error.issue` only where `error` is a parameter typed `Schema.SchemaError`.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description. In the examples, the line `import { Schema } from 'effect';` is the first line and stays as written (imports belong to `migrate-imports`).

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-schema` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Schema` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.Struct @DL-104 @fw:src/validation.ts:60
Scenario: struct and string
  Given the source below
  When the rule runs with --fix
  Then it reports `autoStruct` and `autoString` and the output is the second block
```
```ts
const Req = Schema.Struct({ id: Schema.String });
```
```ts
const Req = z.object({ id: z.string() });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.String @DL-104
Scenario: a namespace import of effect/Schema under another name
  Given `import * as S from 'effect/Schema'` and the source below
  When the rule runs with --fix
  Then it reports `autoString` and the output is the second block
```
```ts
const Name = S.String;
```
```ts
const Name = z.string();
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.optionalKey @DL-104 @fw:src/validation.ts:65
Scenario: an optional key
  Given the source below
  When the rule runs with --fix
  Then it reports `autoStruct`, `autoOptionalKey` and `autoString` and the output is the second block
```
```ts
const Req = Schema.Struct({ note: Schema.optionalKey(Schema.String) });
```
```ts
const Req = z.object({ note: z.optional(z.string()) });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.annotate @DL-104 @fw:src/validation.ts:16
Scenario: a message on a primitive
  Given the source below
  When the rule runs with --fix
  Then it reports `autoAnnotate` once and the output is the second block
```
```ts
const Name = Schema.String.annotate({ message: 'Name must be text' });
```
```ts
const Name = z.string({ error: 'Name must be text' });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.annotate @DL-104 @fw:src/validation.ts:75
Scenario: a message on a struct goes to the second argument of z.object
  Given the source below, whose fields are plain identifiers
  When the rule runs with --fix
  Then it reports `autoAnnotate` once and the output is the second block
```
```ts
const Req = Schema.Struct({ a: aField }).annotate({ message: 'Invalid payload' });
```
```ts
const Req = z.object({ a: aField }, { error: 'Invalid payload' });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.annotateKey @DL-104 @D-S4-09 @fw:src/validation.ts:39
Scenario: a message for the type and a message for the missing key
  Given the source below
  When the rule runs with --fix
  Then it reports `autoMissingKey` once and the output is the second block
```
```ts
const Name = Schema.String.annotate({ message: 'Name must be text' }).annotateKey({ messageMissingKey: 'Name is required' });
```
```ts
const Name = z.string({ error: (issue) => (issue.input === undefined ? 'Name is required' : 'Name must be text') });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.annotateKey @DL-104 @D-S4-09
Scenario: a message for the missing key only keeps the default type message
  Given the source below
  When the rule runs with --fix
  Then it reports `autoMissingKey` once and the output is the second block
```
```ts
const Name = Schema.String.annotateKey({ messageMissingKey: 'Name is required' });
```
```ts
const Name = z.string({ error: (issue) => (issue.input === undefined ? 'Name is required' : undefined) });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.isNonEmpty @DL-104 @fw:src/validation.ts:43
Scenario: a non-empty check with a message
  Given the source below
  When the rule runs with --fix
  Then it reports `autoString` and `autoNonEmpty` and the output is the second block
  And the `.check(...)` call itself is kept, it exists in `zod/mini`
```
```ts
const Name = Schema.String.check(Schema.isNonEmpty({ message: 'Name is required' }));
```
```ts
const Name = z.string().check(z.minLength(1, { error: 'Name is required' }));
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.isNonEmpty @DL-104
Scenario: a non-empty check without a message
  Given the source below
  When the rule runs with --fix
  Then it reports `autoString` and `autoNonEmpty` and the output is the second block
```
```ts
const Name = Schema.String.check(Schema.isNonEmpty());
```
```ts
const Name = z.string().check(z.minLength(1));
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.makeFilter @DL-104 @fw:src/validation.ts:20
Scenario: a filter that returns a condition or a literal message
  Given the source below
  When the rule runs with --fix
  Then it reports `autoFilter` once and the output is the second block
```
```ts
const isHttps = Schema.makeFilter<string>((value) => value.startsWith('https://') || 'Must be https');
```
```ts
const isHttps = z.refine<string>((value) => value.startsWith('https://'), { error: 'Must be https' });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.makeFilter @DL-104
Scenario: a filter written as a conditional that returns true or a literal message
  Given the source below
  When the rule runs with --fix
  Then it reports `autoFilter` once and the output is the second block
```
```ts
const notEmpty = Schema.makeFilter<string>((value) => (value.length > 0 ? true : 'Must not be empty'));
```
```ts
const notEmpty = z.refine<string>((value) => value.length > 0, { error: 'Must not be empty' });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.Type @DL-104 @fw:src/validation.ts:79
Scenario: the decoded and the encoded type of a schema declared in the file
  Given the source below
  When the rule runs with --fix
  Then it reports `autoStruct` and `autoSchemaType` twice and the output is the second block
```
```ts
const Req = Schema.Struct({ a: aField });
type Wire = typeof Req.Encoded;
type Domain = typeof Req.Type;
```
```ts
const Req = z.object({ a: aField });
type Wire = z.input<typeof Req>;
type Domain = z.infer<typeof Req>;
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.decodeUnknownEffect @DL-104 @DL-106 @fw:src/validation.ts:91
Scenario: decoding unknown input, partially applied and fully applied
  Given the source below
  When the rule runs with --fix
  Then it reports `autoDecode` twice and the output is the second block
```
```ts
const decodeReq = Schema.decodeUnknownEffect(Req);
const decoded = Schema.decodeUnknownEffect(Req)(payload);
```
```ts
const decodeReq = decode(Req);
const decoded = decode(Req)(payload);
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.SchemaError @D-32 @fw:src/validation.ts:8
Scenario: the schema error type and its issue field
  Given a parameter typed `Schema.SchemaError`
  When the rule runs with --fix
  Then it reports `autoSchemaError` and `autoErrorIssues`
  And `error.message` is unchanged and the output is the second block
```
```ts
const toBad = (error: Schema.SchemaError) => ({ message: error.message, issue: error.issue });
```
```ts
const toBad = (error: ParseError) => ({ message: error.message, issue: error.issues });
```

```gherkin
@rule:migrate-schema @fix:auto @map:SchemaIssue.makeFormatterStandardSchemaV1 @D-32 @fw:src/validation.ts:6
Scenario: the first issue message through the standard-schema formatter
  Given `import { Schema, SchemaIssue } from 'effect'` and the source below
  When the rule runs with --fix
  Then it reports `autoIssueFormatter` at the factory, `autoSchemaError` and `autoIssueRead`
  And the factory statement is deleted with its line break and the read is `error.issues[0]?.message`
```
```ts
const format = SchemaIssue.makeFormatterStandardSchemaV1();
export const first = (error: Schema.SchemaError) => format(error.issue).issues[0]?.message;
```
```ts
export const first = (error: ParseError) => error.issues[0]?.message;
```

```gherkin
@rule:migrate-schema @fix:auto @map:SchemaIssue.makeFormatterStandardSchemaV1 @D-32
Scenario: any other use of the formatter becomes formatIssues with the input flag and a warning comment
  Given `import { Schema, SchemaIssue } from 'effect'` and the source below
  When the rule runs with --fix
  Then it reports `autoIssueFormatter`, `autoSchemaError` and `autoIssueFormat`
  And the call is `formatIssues(error.issues, { includeInput: true })` followed by the comment `/* may expose rejected input, e.g. secrets *\/`
```
```ts
const format = SchemaIssue.makeFormatterStandardSchemaV1();
export const describe = (error: Schema.SchemaError) => format(error.issue);
```
```ts
export const describe = (error: ParseError) => formatIssues(error.issues, { includeInput: true }) /* may expose rejected input, e.g. secrets *\/;
```

## Fallback

```gherkin
@rule:migrate-schema @fix:none @map:Schema.annotate @DL-104
Scenario: an annotation other than a message has no counterpart (exceptional)
  Given the source below
  When the rule runs
  Then it reports `fallbackAnnotate` once for the whole chain and changes nothing
```
```ts
const Name = Schema.String.annotate({ title: 'Name' });
```

```gherkin
@rule:migrate-schema @fix:none @map:Schema.makeFilter @DL-104
Scenario: a filter that builds its message at run time (exceptional)
  Given the source below
  When the rule runs
  Then it reports `fallbackFilter` and changes nothing
```
```ts
const check = Schema.makeFilter<string>((value) => test(value) || describe(value));
```

```gherkin
@rule:migrate-schema @fix:none @map:Schema.decodeUnknownSync @DL-104
Scenario: a parse that throws (exceptional)
  Given the source below
  When the rule runs
  Then it reports `fallbackDecodeSync` and changes nothing
```
```ts
const value = Schema.decodeUnknownSync(Req)(payload);
```

```gherkin
@rule:migrate-schema @fix:none @map:SchemaIssue.makeFormatterStandardSchemaV1 @D-32
Scenario: a formatter used as a value (exceptional)
  Given `import { Schema, SchemaIssue } from 'effect'` and the source below
  When the rule runs
  Then it reports `fallbackIssueFormatter` once at the factory and changes nothing
```
```ts
const format = SchemaIssue.makeFormatterStandardSchemaV1();
export const all = [format];
```

```gherkin
@rule:migrate-schema @fix:none @map:Schema.decodeTo @DL-104
Scenario: transformations, classes, brands and tagged structs (exceptional)
  Given the source below
  When the rule runs
  Then it reports `fallbackTransform` once for each of the six members and changes nothing
```
```ts
const A = Schema.decodeTo(B, t);
const C = Schema.encodeTo(B, t);
const D = Schema.transform(B, E, t);
class Req extends Schema.Class<Req>('Req')({ a: aField }) {}
const F = Schema.TaggedStruct('F', { a: aField });
const G = Schema.String.pipe(Schema.brand('G'));
```

## Valid

```gherkin
@rule:migrate-schema @fix:none @DL-104
Scenario: nothing to migrate
  Given a file without Effect Schema, a file already on zod/mini, a `Schema` that is not from effect,
  And a call that is already `decode(...)`, a type query on a name that is not a schema of the file,
  And an `.annotate` on a value that is not a schema, and `error.issue` on a value that is not a `Schema.SchemaError`
  When the rule runs
  Then it reports nothing
```
```ts
export const a = 1;
```
```ts
import * as z from 'zod/mini';
const Req = z.object({ id: z.string() });
```
```ts
const Schema = { String: 1 };
export const a = Schema.String;
```
```ts
import { decode } from '@better-effect/schema';
export const run = decode(Req)(payload);
```
```ts
import { Schema } from 'effect';
type T = typeof Other.Type;
export const x = something.annotate({ message: 'm' });
export const f = (error: Other) => error.issue;
```

## Whole file

```gherkin
@rule:migrate-schema @fix:auto @DL-104 @DL-106 @D-32 @D-S4-09 @fw:src/validation.ts
Scenario: the validation module of a feedback worker, rewritten by us, is migrated in repeated passes with migrate-imports
  Given the source below (our own text in the shape of the worker's `validation.ts`)
  And `migrate-schema` and `migrate-imports` both enabled and fixes applied until nothing changes
  Then the output is the second block and no report is left
  And the type-check of that output against zod 4.6.7 is a T-1506 acceptance step (zod is not a dependency yet)
```
```ts
import * as Schema from 'effect/Schema';
import * as SchemaIssue from 'effect/SchemaIssue';

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();
const isHttpUrl = Schema.makeFilter<string>((value) => value.startsWith('https://') || 'Link must start with https://');

export const FeedbackRequest = Schema.Struct({
  message: Schema.String.annotate({ message: 'Message must be text' })
    .annotateKey({ messageMissingKey: 'Message is required' })
    .check(Schema.isNonEmpty({ message: 'Message cannot be empty' })),
  link: Schema.optionalKey(Schema.String.check(isHttpUrl)),
}).annotate({ message: 'Invalid feedback payload' });

export type FeedbackRequest = typeof FeedbackRequest.Type;

export const decodeFeedbackRequest = Schema.decodeUnknownEffect(FeedbackRequest);

export const firstMessage = (error: Schema.SchemaError): string =>
  formatIssue(error.issue).issues[0]?.message ?? error.message;
```
```ts
import type { ParseError } from '@better-effect/schema';
import { decode } from '@better-effect/schema';
import * as z from 'zod/mini';

const isHttpUrl = z.refine<string>((value) => value.startsWith('https://'), { error: 'Link must start with https://' });

export const FeedbackRequest = z.object({
  message: z.string({ error: (issue) => (issue.input === undefined ? 'Message is required' : 'Message must be text') })
    .check(z.minLength(1, { error: 'Message cannot be empty' })),
  link: z.optional(z.string().check(isHttpUrl)),
}, { error: 'Invalid feedback payload' });

export type FeedbackRequest = z.infer<typeof FeedbackRequest>;

export const decodeFeedbackRequest = decode(FeedbackRequest);

export const firstMessage = (error: ParseError): string =>
  error.issues[0]?.message ?? error.message;
```
*/

import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { plugin } from '../../src/presets.ts';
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
    errors: [report('fallbackFilter')],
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

/** Runs `migrate-schema` and `migrate-imports` over `code`, applying fixes until nothing changes (ESLint multipass). */
function fixToFixpoint(code: string): {
  readonly output: string;
  readonly left: readonly string[];
} {
  const names = ['migrate-schema', 'migrate-imports'] as const;
  const ruleSet: Record<string, Rule.RuleModule> = {};
  for (const name of names) {
    const rule = plugin.rules[name];
    if (rule === undefined) throw new Error(`no rule ${name}`);
    const compat = eslintCompatPlugin({
      meta: { name: 'better-effect-lint-migrate-schema' },
      rules: { [name]: rule },
    });
    ruleSet[name] = compat.rules[name] as unknown as Rule.RuleModule;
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
  "import * as z from 'zod/mini';",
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
    expect(result.left).toEqual([]);
  });
});
