/*
# Feature: yagni-effect/no-tag-class-mismatch (packages/lint, src/rules/no-tag-class-mismatch.ts)

Task T-787 (phase 3 re-plan, REPLAN §2 row 16; renamed from `error-extends-tagged`, supersedes its feature file). Catalogue row: #9 `no-tag-class-mismatch` (QG-10 G1, QG-02), severity error, needs syntax, letter R. Rule name in configs: `@better-effect/no-tag-class-mismatch` (until PT-01 the package prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

A failure class that extends `Tagged(tag)` from `@better-effect/core` must use its own class name as the tag, because the tag is the wire `_tag` (D-24: failures serialise as `{ _tag, ...fields }`) and the name logs print. Renaming the tag changes the wire shape, so the rule NEVER auto-fixes: every rewrite is an editor suggestion (PT-14; `@fix:suggest`). The catalogue row lists fix `fix`; this feature follows the REPLAN and the task text (suggestion), see Findings of T-787.

Message ids and texts (catalogue, "what is wrong. Fix: how"):
- `tagMismatch`: "The tag of this failure class differs from the class name. Fix: make the tag equal the class name." Reported on the tag literal. Suggestion `renameTag`: "The tag differs from the class name. Fix: replace the tag with the class name."
- `extendsError`: "A failure class extends an error class directly. Fix: use `Tagged(tag)` as the base class instead of the error class." Reported on the base expression. Suggestion `extendTagged`: "The class does not extend `Tagged`. Fix: use `Tagged('<ClassName>')<{}>` as the base class." Only for named classes.
- `notTagged`: "This class still extends an Effect tagged error. Fix: rewrite it to `Tagged(tag)`." (the task text calls this "incompleteMigration"; the catalogue id `notTagged` wins so the catalogue test stays green). No suggestion: `migrate-tagged-error` owns that rewrite; the message points to it.

Rule contract:
- Looks only at `class X extends <expr>` (declarations and class expressions). `<expr>` is judged when it is: a call `Tagged(<literal>)` (optionally followed by a type-argument list), an identifier or member ending in `Error` (`Error`, `TypeError`, `RangeError`, `AggregateError`, `MyError`), or `Data.TaggedError(...)` / `Schema.TaggedError(...)` calls. Any other base (domain classes, mixins, `Timeout`) is not judged.
- Option `allowedBases` (string array, default exported constant `DEFAULT_ALLOWED_BASES = ['Timeout', 'OpFailure']`): identifiers exempt from `extendsError`. Passing the option REPLACES the default list.
- A `Tagged(...)` argument that is not a string literal (identifier, template with substitutions) cannot be compared: no report.
- Syntax only. `@typed` does not apply; with or without `parserServices.program` the output is identical, nothing crashes.
- Hosts: identical reports and suggestion outputs in oxlint (jsPlugins), ESLint 10 and rslint. Report positions are 1-based line:column of the node named in each scenario.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-tag-class-mismatch` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And `Tagged` is imported from `@better-effect/core` in every source below
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:none @QG-10 @QG-02
Scenario: valid, the tag equals the class name
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { Tagged } from '@better-effect/core';
class NotFound extends Tagged('NotFound')<{ id: string }> {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest @D-24 @PT-14
Scenario: the tag differs from the class name, report and suggestion
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:31 (the tag literal)
  And it offers suggestion `renameTag` and no autofix
  And applying suggestion `renameTag` gives the second block
  And the quote style of the literal and the type argument list are unchanged
```
```ts
import { Tagged } from '@better-effect/core';
class NotFound extends Tagged('Missing')<{ id: string }> {}
```
```ts
import { Tagged } from '@better-effect/core';
class NotFound extends Tagged('NotFound')<{ id: string }> {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest @D-24
Scenario: a double-quoted tag keeps its quote style in the suggestion
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:31
  And applying suggestion `renameTag` gives the second block
```
```ts
import { Tagged } from '@better-effect/core';
class NotFound extends Tagged("Missing") {}
```
```ts
import { Tagged } from '@better-effect/core';
class NotFound extends Tagged("NotFound") {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: a class that extends Error directly gets the suggestion Tagged
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:20 (the base `Error`)
  And applying suggestion `extendTagged` gives the second block
  And no autofix is offered
```
```ts
import { Tagged } from '@better-effect/core';
class Boom extends Error {}
```
```ts
import { Tagged } from '@better-effect/core';
class Boom extends Tagged('Boom')<{}> {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: a class with a body that extends Error keeps its members in the suggestion
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:20
  And applying suggestion `extendTagged` gives the second block
  And every member and the spacing of the body are unchanged
```
```ts
import { Tagged } from '@better-effect/core';
class Boom extends Error {
  code = 7;
}
```
```ts
import { Tagged } from '@better-effect/core';
class Boom extends Tagged('Boom')<{}> {
  code = 7;
}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: other native error bases are judged the same way
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:24 for `TypeError` and at 3:23 for `AppError`
  And each has suggestion `extendTagged` using its own class name as the tag
```
```ts
import { Tagged } from '@better-effect/core';
class BadInput extends TypeError {}
class Wrapped extends AppError {}
declare class AppError {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: valid, an allowed base is exempt by default
  Given the source below and the default `allowedBases`
  When the rule runs
  Then it reports nothing
```
```ts
import { Tagged } from '@better-effect/core';
declare class Timeout {}
class Slow extends Timeout {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: the option allowedBases replaces the default list
  Given the rule option `{ allowedBases: ['AppError'] }`
  And the source below
  When the rule runs
  Then it reports nothing for `A` (allowed by the option)
  And it reports `extendsError` at 4:17 for `Timeout2Error` (the default list no longer applies, and the name ends in Error)
```
```ts
import { Tagged } from '@better-effect/core';
declare class AppError {}
class A extends AppError {}
class B extends Timeout2Error {}
declare class Timeout2Error {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:none @MG-01
Scenario: a leftover Effect tagged base is reported as incomplete migration, without suggestion
  Given the source below
  When the rule runs
  Then it reports `notTagged` at 2:17 (the base call `Data.TaggedError('X')`)
  And no suggestion is offered because `migrate-tagged-error` owns that rewrite
```
```ts
import { Data } from 'effect';
class X extends Data.TaggedError('X')<{ a: number }> {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: a leftover Schema.TaggedError base is reported the same way
  Given the source below
  When the rule runs
  Then it reports `notTagged` at 2:17
  And no suggestion is offered
```
```ts
import { Schema } from 'effect';
class Y extends Schema.TaggedError<Y>()('Y', {}) {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: valid, an unrelated domain base class is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { Tagged } from '@better-effect/core';
declare class BaseRepo {}
class Repo extends BaseRepo {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: an anonymous class expression extending Error is reported without suggestion
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:25
  And no suggestion is offered because there is no class name to use as the tag
```
```ts
import { Tagged } from '@better-effect/core';
const C = class extends Error {};
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: a named class expression uses its own name as the tag
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:31
  And applying suggestion `extendTagged` gives the second block
```
```ts
import { Tagged } from '@better-effect/core';
const C = class Named extends Error {};
```
```ts
import { Tagged } from '@better-effect/core';
const C = class Named extends Tagged('Named')<{}> {};
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: valid, a non-literal tag cannot be compared
  Given the source below
  When the rule runs
  Then it reports nothing and does not crash
```
```ts
import { Tagged } from '@better-effect/core';
const tag = 'Other' as const;
class X extends Tagged(tag) {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: valid, a Tagged call from another library is still compared only when named Tagged from core
  Given the source below, where `Tagged` is imported from `some-other-lib`
  When the rule runs
  Then it reports nothing
```
```ts
import { Tagged } from 'some-other-lib';
class Foo extends Tagged('Bar') {}
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest @typed
Scenario: same output with and without type information
  Given the source of the scenario "the tag differs from the class name"
  When the rule runs in ESLint with `parserServices.program`, in rslint, and in oxlint without it
  Then every host reports `tagMismatch` at 2:31 with the same message text
  And every host offers `renameTag` with the same output
  And no host crashes when `parserServices.program` is missing
```

```gherkin
@rule:no-tag-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: idempotent second pass
  Given the output of applying `extendTagged` to `class Boom extends Error {}`
  And the output of applying `renameTag` to the mismatching class
  When the rule runs again on each output
  Then it reports nothing and offers nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noTagClassMismatchRule } from '../../src/rules/no-tag-class-mismatch.ts';

// The rule has no autofix, so no invalid case has a string `output` (`output: null`); suggestion outputs are
// checked per report. Reports without a suggestion omit the `suggestions` key (the tester then requires that
// none is offered). The rule is syntax-only: the typed table only proves that type information changes nothing.
const lines = (...rows: string[]): string => rows.join('\n');

/** Expected report at a 1-based position with at most one suggestion. */
function at(
  messageId: string,
  line: number,
  column: number,
  suggestion?: { readonly id: string; readonly output: string },
): ExpectedReport {
  return suggestion === undefined
    ? { messageId, line, column }
    : {
        ...reportWithSuggestions(messageId, [
          { messageId: suggestion.id, output: suggestion.output },
        ]),
        line,
        column,
      };
}

const valid: ValidCase[] = [
  {
    name: '[no-tag-class-mismatch] valid, the tag equals the class name',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
    ),
  },
  {
    name: '[no-tag-class-mismatch] valid, an allowed base is exempt by default',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'declare class Timeout {}',
      'class Slow extends Timeout {}',
    ),
  },
  {
    name: '[no-tag-class-mismatch] valid, an unrelated domain base class is not judged',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'declare class BaseRepo {}',
      'class Repo extends BaseRepo {}',
    ),
  },
  {
    name: '[no-tag-class-mismatch] valid, a non-literal tag cannot be compared',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "const tag = 'Other' as const;",
      'class X extends Tagged(tag) {}',
    ),
  },
  {
    name: '[no-tag-class-mismatch] valid, a Tagged call from another library is not compared',
    code: lines("import { Tagged } from 'some-other-lib';", "class Foo extends Tagged('Bar') {}"),
  },
  {
    name: '[no-tag-class-mismatch] valid, the output of renameTag is accepted (idempotent)',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
    ),
  },
  {
    name: '[no-tag-class-mismatch] valid, the output of extendTagged is accepted (idempotent)',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "class Boom extends Tagged('Boom')<{}> {}",
    ),
  },
  {
    name: '[no-tag-class-mismatch] valid, the output of extendTagged on a class expression is accepted (idempotent)',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "const C = class Named extends Tagged('Named')<{}> {};",
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-tag-class-mismatch] the tag differs from the class name, report and suggestion',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "class NotFound extends Tagged('Missing')<{ id: string }> {}",
    ),
    errors: [
      at('tagMismatch', 2, 31, {
        id: 'renameTag',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] a double-quoted tag keeps its quote style in the suggestion',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'class NotFound extends Tagged("Missing") {}',
    ),
    errors: [
      at('tagMismatch', 2, 31, {
        id: 'renameTag',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          'class NotFound extends Tagged("NotFound") {}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] a class that extends Error directly gets the suggestion Tagged',
    code: lines("import { Tagged } from '@better-effect/core';", 'class Boom extends Error {}'),
    errors: [
      at('extendsError', 2, 20, {
        id: 'extendTagged',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          "class Boom extends Tagged('Boom')<{}> {}",
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] a class with a body that extends Error keeps its members in the suggestion',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'class Boom extends Error {',
      '  code = 7;',
      '}',
    ),
    errors: [
      at('extendsError', 2, 20, {
        id: 'extendTagged',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          "class Boom extends Tagged('Boom')<{}> {",
          '  code = 7;',
          '}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] other native error bases are judged the same way',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'class BadInput extends TypeError {}',
      'class Wrapped extends AppError {}',
      'declare class AppError {}',
    ),
    errors: [
      at('extendsError', 2, 24, {
        id: 'extendTagged',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          "class BadInput extends Tagged('BadInput')<{}> {}",
          'class Wrapped extends AppError {}',
          'declare class AppError {}',
        ),
      }),
      at('extendsError', 3, 23, {
        id: 'extendTagged',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          'class BadInput extends TypeError {}',
          "class Wrapped extends Tagged('Wrapped')<{}> {}",
          'declare class AppError {}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] the option allowedBases replaces the default list',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'declare class AppError {}',
      'class A extends AppError {}',
      'class B extends Timeout2Error {}',
      'declare class Timeout2Error {}',
    ),
    options: [{ allowedBases: ['AppError'] }],
    errors: [
      at('extendsError', 4, 17, {
        id: 'extendTagged',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          'declare class AppError {}',
          'class A extends AppError {}',
          "class B extends Tagged('B')<{}> {}",
          'declare class Timeout2Error {}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] a leftover Effect tagged base is reported as incomplete migration, without suggestion',
    code: lines(
      "import { Data } from 'effect';",
      "class X extends Data.TaggedError('X')<{ a: number }> {}",
    ),
    errors: [at('notTagged', 2, 17)],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] a leftover Schema.TaggedError base is reported the same way',
    code: lines(
      "import { Schema } from 'effect';",
      "class Y extends Schema.TaggedError<Y>()('Y', {}) {}",
    ),
    errors: [at('notTagged', 2, 17)],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] an anonymous class expression extending Error is reported without suggestion',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'const C = class extends Error {};',
    ),
    errors: [at('extendsError', 2, 25)],
    output: null,
  },
  {
    name: '[no-tag-class-mismatch] a named class expression uses its own name as the tag',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'const C = class Named extends Error {};',
    ),
    errors: [
      at('extendsError', 2, 31, {
        id: 'extendTagged',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          "const C = class Named extends Tagged('Named')<{}> {};",
        ),
      }),
    ],
    output: null,
  },
];

const typedInvalid: InvalidCase[] = [
  {
    name: '[no-tag-class-mismatch] same output with type information',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "class NotFound extends Tagged('Missing')<{ id: string }> {}",
    ),
    errors: [
      at('tagMismatch', 2, 31, {
        id: 'renameTag',
        output: lines(
          "import { Tagged } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
        ),
      }),
    ],
    output: null,
  },
];

runRuleCases(
  'no-tag-class-mismatch',
  noTagClassMismatchRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'no-tag-class-mismatch (typed)',
  noTagClassMismatchRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
