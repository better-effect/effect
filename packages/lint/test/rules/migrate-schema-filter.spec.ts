/*
BDD source: ai-plans/bdd/lint/migrate-schema-filter-shapes.feature.md, verbatim.

# Feature: yagni-effect/migrate-schema, filters and missing-key messages (packages/lint, src/rules/migrate-schema)

Task T-1597 (session 4; gap N2 and N10 of the feedback-worker run 2, T-1517). Extends `migrate-schema.feature.md` (T-1505, frozen); that file and its spec stay as they are. This file narrows its scoped decision "any other body (a block, a computed message) is `fallbackFilter`": the shapes below are now rewritten, everything else is still `fallbackFilter`. Mode: syntax. Fix: automatic where the behaviour is the same by construction. Rule name in configs: `@better-effect/migrate-schema`. Guide anchor `#rule-migrate-schema`.

Target: `z.check<T>(fn)` from `zod/mini` (DL-104). The filter function is kept as written and called with the value, so the tests it makes and the messages it returns are untouched; the wrapper only turns a returned string into an issue. The emitted text of a rewritten filter is exactly:

```
z.check<T>((ctx) => {
  const message = (F)(ctx.value);
  if (typeof message === 'string') {
    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });
  }
})
```

where `F` is the source function text unchanged, except that a parameter without a type annotation gets `: T` (T is the type argument of `makeFilter<T>`). The lines of `F` keep their own indentation; the wrapper lines are indented two spaces per level from the start of the statement. The formatter of the project tidies the layout afterwards.

Why the behaviour is the same: an Effect filter passes when it returns `true` and fails with the returned string as its message. A function whose every result is provably `true` or a string therefore needs nothing else. "Provable" means every `return` of a block, or the body of an expression function, is one of:
- `true`;
- a string literal, a template literal, or a concatenation of strings (a message);
- `test || message` or `test ? true : message` where `message` is one of the previous kinds.
Anything else (`return false`, `return describe(value)`, a result of unknown type, a parameter that cannot be typed) is not provable: `fallbackFilter`, code unchanged. A single expression `test || 'literal'` or `test ? true : 'literal'` keeps the T-1505 form `z.refine` (`autoFilter`); the new form is reported as `autoFilterCheck`.

New message ids and texts (what is wrong, then Fix):
- `autoFilterCheck`: "A filter that returns `true` or a message, written as a block or with a computed message, is a custom check. Fix: `z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })`, with the function kept as it is."

Changed behaviour of an existing id:
- `autoMissingKey` when the missing-key text and the type text are the same string (compared by value; quote style does not matter): there is nothing to tell apart, so the output is `z.string({ error: 'text' })` with the type text exactly as written. The callback is written only when the two texts differ (⚑ S4-09, default a, unchanged). The `fallbackFilter` text stays as in T-1505.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). In the examples, the line `import { Schema } from 'effect';` is the first line and stays as written (imports belong to `migrate-imports`).

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-schema` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Schema` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.makeFilter @DL-104 @fw:src/validation.ts:20
Scenario: a block body with an early return and a final condition or message
  Given the source below
  When the rule runs with --fix
  Then it reports `autoFilterCheck` once and the output is the second block
  And the function text is kept and its parameter gets the type of the type argument
```
```ts
const isHttpUrl = Schema.makeFilter<string>((value) => {
  if (!URL.canParse(value)) {
    return 'url must be a valid http/https URL';
  }
  return value.startsWith('http') || 'url must be a valid http/https URL';
});
```
```ts
const isHttpUrl = z.check<string>((ctx) => {
  const message = ((value: string) => {
  if (!URL.canParse(value)) {
    return 'url must be a valid http/https URL';
  }
  return value.startsWith('http') || 'url must be a valid http/https URL';
})(ctx.value);
  if (typeof message === 'string') {
    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });
  }
});
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.makeFilter @DL-104 @fw:src/validation.ts:31
Scenario: a block body with a declaration before the final return
  Given the source below
  When the rule runs with --fix
  Then it reports `autoFilterCheck` once and the output is the second block
```
```ts
const isTimestamp = Schema.makeFilter<string>((value) => {
  const timestamp = new Date(value);
  return !Number.isNaN(timestamp.getTime()) || 'timestamp must be a valid timestamp';
});
```
```ts
const isTimestamp = z.check<string>((ctx) => {
  const message = ((value: string) => {
  const timestamp = new Date(value);
  return !Number.isNaN(timestamp.getTime()) || 'timestamp must be a valid timestamp';
})(ctx.value);
  if (typeof message === 'string') {
    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });
  }
});
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.makeFilter @DL-104
Scenario: a message computed from the value with a template literal
  Given the source below
  When the rule runs with --fix
  Then it reports `autoFilterCheck` once and the output is the second block
```
```ts
const shortEnough = Schema.makeFilter<string>((value) => value.length <= 10 || `Too long: ${value.length} characters`);
```
```ts
const shortEnough = z.check<string>((ctx) => {
  const message = ((value: string) => value.length <= 10 || `Too long: ${value.length} characters`)(ctx.value);
  if (typeof message === 'string') {
    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });
  }
});
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.makeFilter @DL-104
Scenario: a conditional that returns true or a concatenated message, with a typed parameter
  Given the source below
  When the rule runs with --fix
  Then it reports `autoFilterCheck` once and the output is the second block
  And the parameter keeps its own annotation
```
```ts
const notBlank = Schema.makeFilter<string>((value: string) => (value.trim() !== '' ? true : 'Field ' + 'is blank'));
```
```ts
const notBlank = z.check<string>((ctx) => {
  const message = ((value: string) => (value.trim() !== '' ? true : 'Field ' + 'is blank'))(ctx.value);
  if (typeof message === 'string') {
    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });
  }
});
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.makeFilter @DL-104
Scenario: the filter is used in a check chain and stays one expression
  Given the source below
  When the rule runs with --fix
  Then it reports `autoString` and `autoFilterCheck`
  And the output is the second block
```
```ts
const Email = Schema.String.check(Schema.makeFilter<string>((value) => {
  return value.includes('@') || 'Invalid email';
}));
```
```ts
const Email = z.string().check(z.check<string>((ctx) => {
  const message = ((value: string) => {
  return value.includes('@') || 'Invalid email';
})(ctx.value);
  if (typeof message === 'string') {
    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });
  }
}));
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.annotateKey @DL-104 @D-S4-09 @fw:src/validation.ts:34
Scenario: the missing-key text equals the type text, so no callback is written
  Given the source below (the quote styles differ on purpose)
  When the rule runs with --fix
  Then it reports `autoMissingKey` once and the output is the second block
  And the output has no conditional: both branches would be the same string
```
```ts
const Message = Schema.String.annotate({ message: "Message is required" }).annotateKey({ messageMissingKey: 'Message is required' });
```
```ts
const Message = z.string({ error: "Message is required" });
```

```gherkin
@rule:migrate-schema @fix:auto @map:Schema.annotateKey @DL-104 @D-S4-09
Scenario: the missing-key text differs from the type text, so the callback stays
  Given the source below
  When the rule runs with --fix
  Then it reports `autoMissingKey` once and the output is the second block
```
```ts
const Email = Schema.String.annotate({ message: 'Invalid email' }).annotateKey({ messageMissingKey: 'Missing email' });
```
```ts
const Email = z.string({ error: (issue) => (issue.input === undefined ? 'Missing email' : 'Invalid email') });
```

## Exceptional

```gherkin
@rule:migrate-schema @fix:none @map:Schema.makeFilter @DL-104
Scenario: a block that returns a value of unknown type
  Given the source below
  When the rule runs
  Then it reports `fallbackFilter` and changes nothing
```
```ts
const checked = Schema.makeFilter<string>((value) => {
  if (value === '') {
    return 'empty';
  }
  return describe(value);
});
```

```gherkin
@rule:migrate-schema @fix:none @map:Schema.makeFilter @DL-104
Scenario: a function that can return false (a failure with no message)
  Given the source below
  When the rule runs
  Then it reports `fallbackFilter` and changes nothing
```
```ts
const positive = Schema.makeFilter<number>((value) => {
  if (value > 0) {
    return true;
  }
  return false;
});
```

```gherkin
@rule:migrate-schema @fix:none @map:Schema.makeFilter @DL-104
Scenario: a block body whose parameter cannot be typed (no type argument, no annotation)
  Given the source below
  When the rule runs
  Then it reports `fallbackFilter` and changes nothing
```
```ts
const untyped = Schema.makeFilter((value) => {
  return value !== '' || 'empty';
});
```

## Whole file

```gherkin
@rule:migrate-schema @fix:auto @DL-104 @D-S4-09 @fw:src/validation.ts
Scenario: a validation module with a block filter and an equal missing-key text, migrated with migrate-imports
  Given the source below (our own text in the shape of the worker's `validation.ts`)
  And `migrate-schema` and `migrate-imports` both enabled and fixes applied until nothing changes
  Then the output is the second block and no report is left
```
```ts
import * as Schema from 'effect/Schema';

const isHttpUrl = Schema.makeFilter<string>((value) => {
  if (!URL.canParse(value)) {
    return 'url must be a valid http/https URL';
  }
  return value.startsWith('http') || 'url must be a valid http/https URL';
});

export const Request = Schema.Struct({
  message: Schema.String.annotate({ message: 'Message is required' }).annotateKey({ messageMissingKey: 'Message is required' }),
  url: Schema.optionalKey(Schema.String.check(isHttpUrl)),
});
```
```ts
import * as z from 'zod/mini';

const isHttpUrl = z.check<string>((ctx) => {
  const message = ((value: string) => {
  if (!URL.canParse(value)) {
    return 'url must be a valid http/https URL';
  }
  return value.startsWith('http') || 'url must be a valid http/https URL';
})(ctx.value);
  if (typeof message === 'string') {
    ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true });
  }
});

export const Request = z.object({
  message: z.string({ error: 'Message is required' }),
  url: z.optional(z.string().check(isHttpUrl)),
});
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
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEAD = "import { Schema } from 'effect';";
const withHead = (...rows: string[]): string => lines(HEAD, ...rows);

/** The wrapper of a rewritten filter (T-1597), around the function text `fn`. */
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

runRuleCases(
  'migrate-schema-filter',
  migrateSchemaRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

/** Runs `migrate-schema` and `migrate-imports` over `code`, applying fixes until nothing changes (ESLint multipass). */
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
    ruleSet[name] = compat.rules[name] as unknown as Rule.RuleModule;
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
  "import * as z from 'zod/mini';",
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
    expect(result.left).toEqual([]);
  });
});
