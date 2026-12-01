/*
BDD source: ai-plans/bdd/lint/migrate-error-handling-defect-text.feature.md, verbatim.

# Feature: yagni-effect/migrate-error-handling, text of a defect (packages/lint, src/rules/migrate-error-handling.ts)

Task T-1597 (session 4; gap N6 / G8 of the feedback-worker run 2, T-1517; decision ⚑ S4-08, default (a)). Extends `migrate-error-handling.feature.md` (T-769, frozen); that file and its spec stay as they are. Rule kind: migration. Mode: syntax. Fix: automatic for the one shape below; every other `Cause.pretty` use is reported and left unchanged. Rule name in configs: `@better-effect/migrate-error-handling`. Guide anchor `#error-handling`.

Background: there is no cause tree here (DL-07, CC-01); a defect is whatever was thrown. The worker turns an unknown thrown value into the message of its own error with `Cause.pretty(Cause.die(error))`. Default taken for ⚑ S4-08 (the user has not answered; options were (a) inline expression, (b) a core helper `describeDefect`, (c) fallback with a report entry): (a), no core change, no new export. The text is the stack when the value is an `Error` that has one, else its message, else `String(value)`.

Rewrite: `Cause.pretty(Cause.die(x))` becomes `x instanceof Error ? x.stack ?? x.message : String(x)`, where `x` is an identifier or a member chain of identifiers (`result.defect`, no calls, no computed keys, no optional chain): `x` is written three times, so it must be free of side effects. The expression is put in parentheses when the call is an operand of a binary, logical or conditional-test position, or is spread, member-accessed or called; it is not parenthesised as an object property value, an array element, a call argument, a template substitution, a return operand or an initialiser.

Message ids and texts (what is wrong, then Fix):
- `autoDefectText`: "Rendering a thrown value as text needs no cause. Fix: `x instanceof Error ? x.stack ?? x.message : String(x)` (⚑ S4-08, default a)."
- `fallbackCausePretty`: "A cause has no counterpart here. Fix: take the thrown value from the `defect` member of `settle(op)` and write the text by hand, or move the code that builds the value out of the call so it can be read twice."

Reported at the `Cause.pretty(...)` call (the whole call). `Cause.pretty(cause)` where the argument is not `Cause.die(x)` with a simple `x`, and `Cause.pretty(Cause.die(f()))`, are `fallbackCausePretty`, no fix. A bare `Cause.die(x)` that is not the argument of `Cause.pretty` is not covered by this feature (open: it has no known use outside tests; `fallbackCause` and the T-1517 run report keep it visible). The `Cause` binding is recognised through `import { Cause } from 'effect'` and `import * as Cause from 'effect/Cause'` under any local name. The import is removed by `migrate-imports` once unused (D-YE-06).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). In the examples, the line `import { Cause } from 'effect';` is the first line and stays as written.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-error-handling` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Cause` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-error-handling @fix:auto @map:Cause.pretty @S4-08 @fw:src/errors.ts:56
Scenario: the pretty text of a die of an identifier, as an object property value
  Given the source below
  When the rule runs with --fix
  Then it reports `autoDefectText` once and the output is the second block
  And no parentheses are added
```
```ts
const toError = (error: unknown) => ({ message: Cause.pretty(Cause.die(error)) });
```
```ts
const toError = (error: unknown) => ({ message: error instanceof Error ? error.stack ?? error.message : String(error) });
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Cause.pretty @S4-08
Scenario: a member chain of identifiers as the thrown value
  Given the source below
  When the rule runs with --fix
  Then it reports `autoDefectText` once and the output is the second block
```
```ts
const text = (result: { defect: unknown }) => Cause.pretty(Cause.die(result.defect));
```
```ts
const text = (result: { defect: unknown }) => result.defect instanceof Error ? result.defect.stack ?? result.defect.message : String(result.defect);
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Cause.pretty @S4-08
Scenario: an operand of a binary operator gets parentheses
  Given the source below
  When the rule runs with --fix
  Then it reports `autoDefectText` once and the output is the second block
```
```ts
const line = (error: unknown) => 'defect: ' + Cause.pretty(Cause.die(error));
```
```ts
const line = (error: unknown) => 'defect: ' + (error instanceof Error ? error.stack ?? error.message : String(error));
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Cause.pretty @S4-08
Scenario: a call argument and a template substitution need no parentheses
  Given the source below
  When the rule runs with --fix
  Then it reports `autoDefectText` twice and the output is the second block
```
```ts
console.error(Cause.pretty(Cause.die(error)));
const note = `failed: ${Cause.pretty(Cause.die(error))}`;
```
```ts
console.error(error instanceof Error ? error.stack ?? error.message : String(error));
const note = `failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`;
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Cause.pretty @S4-08
Scenario: a namespace import of effect/Cause under another name
  Given `import * as C from 'effect/Cause'` and the source below
  When the rule runs with --fix
  Then it reports `autoDefectText` once and the output is the second block
```
```ts
export const text = (error: unknown) => C.pretty(C.die(error));
```
```ts
export const text = (error: unknown) => error instanceof Error ? error.stack ?? error.message : String(error);
```

## Exceptional

```gherkin
@rule:migrate-error-handling @fix:none @map:Cause.pretty @S4-08
Scenario: the thrown value is a call (it would run three times)
  Given the source below
  When the rule runs
  Then it reports `fallbackCausePretty` and changes nothing
```
```ts
export const text = () => Cause.pretty(Cause.die(read()));
```

```gherkin
@rule:migrate-error-handling @fix:none @map:Cause.pretty @S4-08
Scenario: a cause that is not a die of a simple value
  Given the source below
  When the rule runs
  Then it reports `fallbackCausePretty` once and changes nothing
```
```ts
export const text = (cause: Cause.Cause<unknown>) => Cause.pretty(cause);
```

## Valid

```gherkin
@rule:migrate-error-handling @fix:none @S4-08
Scenario: `Cause` that is not from effect, and a die that is not rendered
  Given the sources below
  When the rule runs
  Then it reports nothing
```
```ts
const Cause = { pretty: (x: unknown) => String(x), die: (x: unknown) => x };
export const a = (error: unknown) => Cause.pretty(Cause.die(error));
```
```ts
import { Cause } from 'effect';
export const b = (error: unknown) => Cause.die(error);
```

## Whole file

```gherkin
@rule:migrate-error-handling @fix:auto @S4-08 @fw:src/errors.ts
Scenario: the error helper of a feedback worker, rewritten by us, is migrated with migrate-imports
  Given the source below (our own text in the shape of the worker's `errors.ts`)
  And `migrate-error-handling` and `migrate-imports` both enabled and fixes applied until nothing changes
  Then the output is the second block and no report is left
  And the `effect/Cause` import is gone
```
```ts
import * as Cause from 'effect/Cause';

interface InternalServerError {
  readonly message: string;
}

export const toInternalServerError = (error: unknown): InternalServerError => {
  if (error instanceof Error) {
    return { message: error.message };
  }
  return { message: Cause.pretty(Cause.die(error)) };
};
```
```ts
interface InternalServerError {
  readonly message: string;
}

export const toInternalServerError = (error: unknown): InternalServerError => {
  if (error instanceof Error) {
    return { message: error.message };
  }
  return { message: error instanceof Error ? error.stack ?? error.message : String(error) };
};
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
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEAD = "import { Cause } from 'effect';";
const withHead = (...rows: string[]): string => lines(HEAD, ...rows);

/** The text of a defect with the planner default of ⚑ S4-08 (a). */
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

/** Runs `migrate-error-handling` and `migrate-imports` over `code`, applying fixes until nothing changes. */
function fixToFixpoint(code: string): {
  readonly output: string;
  readonly left: readonly string[];
} {
  const names = ['migrate-error-handling', 'migrate-imports'] as const;
  const ruleSet: Record<string, Rule.RuleModule> = {};
  for (const name of names) {
    const rule = plugin.rules[name];
    if (rule === undefined) throw new Error(`no rule ${name}`);
    const compat = eslintCompatPlugin({
      meta: { name: 'better-effect-lint-migrate-error-handling-defect-text' },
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
    expect(result.left).toEqual([]);
  });
});
