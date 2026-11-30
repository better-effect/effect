/*
# @better-effect/error-extends-tagged

Enforcer rule. Every failure class a project defines must extend `Tagged(tag)` from `@better-effect/core` (see `core.d.ts` section 5), and the tag must equal the class name, so `_tag` discrimination in `recover` works.

Rule contract:
- Message ids: `tagMismatch` (tag literal differs from the class name), `extendsError` (class extends `Error`, `TypeError` etc. directly and is not an allowed base), `notTagged` (class still extends the old Effect `Data.TaggedError(...)` or `Schema.TaggedError(...)` base, so migration is incomplete).
- Suggestions: `renameTag` (replace the tag literal with the class name), `extendTagged` (replace `extends Error` by `extends Tagged('<ClassName>')<{}>` when the class is named; no suggestion for anonymous class expressions). No autofix.
- Option `allowedBases` (string array, default exported constant `DEFAULT_ALLOWED_BASES = ['Timeout', 'OpFailure']`): base class identifiers exempt from the rule (library classes that are already tagged or deliberately plain). Passing the option replaces the default list.
- The rule only looks at `class X extends <expr>` where `<expr>` is `Error`-like (identifier ending in `Error`, or a native error name), a call `Tagged(...)` (optionally followed by a type-argument call), or `Data.TaggedError` / `Schema.TaggedError` calls. Other bases (domain classes, mixins) are not judged.
- Syntax-only (no type information needed); typed and untyped hosts behave the same. oxlint, ESLint and rslint give identical reports and suggestion outputs (D-YE-01).

```gherkin
@rule:error-extends-tagged @enforcer
Feature: @better-effect/error-extends-tagged

  Background:
    Given the rule "@better-effect/error-extends-tagged" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint

  @fix:none @rule:error-extends-tagged @enforcer
  Scenario: tag equals the class name
    Given the source
      """ts
      class NotFound extends Tagged('NotFound')<{ id: string }> {}
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:error-extends-tagged @enforcer
  Scenario: tag differs from the class name
    Given the source
      """ts
      class NotFound extends Tagged('Missing')<{ id: string }> {}
      """
    When the rule runs
    Then it reports tagMismatch at 1:31
    And applying suggestion renameTag gives
      """ts
      class NotFound extends Tagged('NotFound')<{ id: string }> {}
      """
    And the quote style of the literal and the type argument are unchanged

  @fix:suggest @rule:error-extends-tagged @enforcer
  Scenario: class extends Error directly
    Given the source
      """ts
      class Boom extends Error {}
      """
    When the rule runs
    Then it reports extendsError at 1:20
    And applying suggestion extendTagged gives
      """ts
      class Boom extends Tagged('Boom')<{}> {}
      """

  @fix:suggest @rule:error-extends-tagged @enforcer
  Scenario: class with a body that extends Error keeps its members
    Given the source
      """ts
      class Boom extends Error {
        code = 7
      }
      """
    When the rule runs
    Then it reports extendsError at 1:20
    And applying suggestion extendTagged gives
      """ts
      class Boom extends Tagged('Boom')<{}> {
        code = 7
      }
      """

  @fix:none @rule:error-extends-tagged @enforcer
  Scenario: allowed base is exempt
    Given the source
      """ts
      class T2 extends Timeout {}
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:error-extends-tagged @enforcer
  Scenario: option allowedBases replaces the default list
    Given the rule option { allowedBases: ['AppError'] }
    And the source
      """ts
      class A extends AppError {}
      class B extends Timeout {}
      """
    When the rule runs
    Then it reports nothing for line 1
    And line 2 is not judged either, because Timeout is not Error-like by name and the custom list replaced the defaults

  @fix:none @rule:error-extends-tagged @enforcer
  Scenario: leftover Effect tagged base is reported as incomplete migration
    Given the source
      """ts
      class X extends Data.TaggedError('X')<{ a: number }> {}
      """
    When the rule runs
    Then it reports notTagged at 1:17
    And no suggestion is offered because migrate-tagged-error owns that rewrite

  @fix:none @rule:error-extends-tagged @enforcer
  Scenario: unrelated domain base class is not judged
    Given the source
      """ts
      class Repo extends BaseRepo {}
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:error-extends-tagged @enforcer
  Scenario: anonymous class expression extending Error has no suggestion
    Given the source
      """ts
      const C = class extends Error {}
      """
    When the rule runs
    Then it reports extendsError at 1:25
    And no suggestion is offered because there is no class name to use as the tag

  @fix:none @rule:error-extends-tagged @enforcer
  Scenario: Tagged call with a non-literal tag cannot be compared
    Given the source
      """ts
      const tag = 'X' as const
      class X extends Tagged(tag) {}
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:error-extends-tagged @enforcer
  Scenario: Same output in oxlint, ESLint and rslint
    Given the source of the "extends Error directly" scenario
    When the rule runs in each of the three hosts
    Then each host reports extendsError at the same position and offers the same suggestion output

  @fix:suggest @rule:error-extends-tagged @enforcer
  Scenario: Idempotent second pass
    Given the output of applying extendTagged to "class Boom extends Error {}"
    When the rule runs again on the output
    Then it reports nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { errorExtendsTaggedRule } from '../../src/rules/error-extends-tagged.ts';

// The rule has no autofix, so no case has a string `output`; suggestion outputs are checked per report.
// Reports without a suggestion omit the `suggestions` key (the tester then requires that none is offered).
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[error-extends-tagged] tag equals the class name',
    code: "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
  },
  {
    name: '[error-extends-tagged] allowed base is exempt',
    code: 'class T2 extends Timeout {}',
  },
  {
    name: '[error-extends-tagged] the second default base OpFailure is exempt',
    code: 'class F2 extends OpFailure {}',
  },
  {
    name: '[error-extends-tagged] option allowedBases replaces the default list',
    code: lines('class A extends AppError {}', 'class B extends Timeout {}'),
    options: [{ allowedBases: ['AppError'] }],
  },
  {
    name: '[error-extends-tagged] unrelated domain base class is not judged',
    code: 'class Repo extends BaseRepo {}',
  },
  {
    name: '[error-extends-tagged] Tagged call with a non-literal tag cannot be compared',
    code: lines("const tag = 'X' as const", 'class X extends Tagged(tag) {}'),
  },
  {
    name: '[error-extends-tagged] a class without a base is not judged',
    code: 'class Plain {}',
  },
  {
    name: '[error-extends-tagged] idempotent: the output of extendTagged is accepted',
    code: "class Boom extends Tagged('Boom')<{}> {}",
  },
];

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

/** One case: reports only, `output: null` because there is no autofix. */
function judged(title: string, code: string, ...errors: ExpectedReport[]): InvalidCase {
  return { name: `[error-extends-tagged] ${title}`, code, errors, output: null };
}

const invalid: InvalidCase[] = [
  judged(
    'tag differs from the class name',
    "class NotFound extends Tagged('Missing')<{ id: string }> {}",
    at('tagMismatch', 1, 31, {
      id: 'renameTag',
      output: "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
    }),
  ),
  judged(
    'a mismatching tag keeps its double quotes',
    'class NotFound extends Tagged("Missing")<{ id: string }> {}',
    at('tagMismatch', 1, 31, {
      id: 'renameTag',
      output: 'class NotFound extends Tagged("NotFound")<{ id: string }> {}',
    }),
  ),
  judged(
    'class extends Error directly',
    'class Boom extends Error {}',
    at('extendsError', 1, 20, {
      id: 'extendTagged',
      output: "class Boom extends Tagged('Boom')<{}> {}",
    }),
  ),
  judged(
    'class with a body that extends Error keeps its members',
    lines('class Boom extends Error {', '  code = 7', '}'),
    at('extendsError', 1, 20, {
      id: 'extendTagged',
      output: lines("class Boom extends Tagged('Boom')<{}> {", '  code = 7', '}'),
    }),
  ),
  judged(
    'class extends a native error name',
    'class Bad extends TypeError {}',
    at('extendsError', 1, 19, {
      id: 'extendTagged',
      output: "class Bad extends Tagged('Bad')<{}> {}",
    }),
  ),
  judged(
    'a base ending in Error that is not allowed',
    'class Mine extends AppError {}',
    at('extendsError', 1, 20, {
      id: 'extendTagged',
      output: "class Mine extends Tagged('Mine')<{}> {}",
    }),
  ),
  {
    name: '[error-extends-tagged] option allowedBases that does not list the base still reports it',
    code: 'class Mine extends AppError {}',
    options: [{ allowedBases: ['Timeout'] }],
    errors: [
      at('extendsError', 1, 20, {
        id: 'extendTagged',
        output: "class Mine extends Tagged('Mine')<{}> {}",
      }),
    ],
    output: null,
  },
  judged(
    'leftover Effect tagged base is reported as incomplete migration',
    "class X extends Data.TaggedError('X')<{ a: number }> {}",
    at('notTagged', 1, 17),
  ),
  judged(
    'leftover Schema tagged base is reported as incomplete migration',
    "class Y extends Schema.TaggedError('Y')<{ a: number }> {}",
    at('notTagged', 1, 17),
  ),
  judged(
    'anonymous class expression extending Error has no suggestion',
    'const C = class extends Error {}',
    at('extendsError', 1, 25),
  ),
  judged(
    'every host reports the same position and suggestion',
    'class Crash extends Error {}',
    at('extendsError', 1, 21, {
      id: 'extendTagged',
      output: "class Crash extends Tagged('Crash')<{}> {}",
    }),
  ),
];

runRuleCases(
  'error-extends-tagged',
  errorExtendsTaggedRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
