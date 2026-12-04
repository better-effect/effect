/*
# Feature: yagni-effect/no-retry-if (packages/lint, src/rules/no-retry-if.ts)

Catalogue row #21 `no-retry-if` (QG-12; owner decisions Q17 and Q87), severity error, needs TYPES, fix `fix`, engine L2 (ESLint with typescript-eslint and a project service; oxlint and rslint give plugin rules no program), letter R (recommended, strict, migrate-from-effect, typed). Rule name in configs: `@better-effect/no-retry-if`. No options.

`retryIf` decides on the value an op returns and `retryOnError` decides on its typed failure. An error predicate under `retryIf` receives the value at run time, so failures are silently never retried. The rule reports it only when the type checker proves that the predicate takes the error.

Message ids and texts ("what is wrong. Fix: how"):

- `retryIfTakesError`: "`retryIf` decides on the returned value, but the types show this predicate takes the error. Fix: Rename the key to `retryOnError`"
- `retryIfDoesNotFitRetryOnError`: "`retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`. Fix: Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a boolean or a promise of one"
- `retryOnErrorAlreadySet`: "`retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set. Fix: Move this check into `retryOnError` and remove `retryIf`"

Rule contract:

- The call: `retry` of `@better-effect/schedule` (also through `@better-effect/kit/schedule`, an alias or a namespace member), reached through the import binding, with an object literal as its second argument that has a `retryIf` key. A `retry` of any other package, a local function and a binding that shadows the import are not this call.
- A and E come from the resolved signature of the call: A is the parameter of the instantiated `retryIf` callback V; E is the parameter of the callable member T of the instantiated `retryOnError`.
- F is the type of the `retryIf` value. It is judged only when it has exactly one call signature; P is the first parameter type of that signature.
- Report only when A, E and P exist, none of them is `any` or `unknown`, P is assignable to E, P is not assignable to A, and F as a whole is not assignable to V.
- The report is on the `retryIf` key. The key is renamed by an autofix only when F as a whole is assignable to T; otherwise there is no fix. When the object already has `retryOnError`, or has a spread or a bracketed key that is not a string literal, there is no fix either. There is never a suggestion.
- Without type information the rule returns no listeners: no report, no crash.

In the scenarios `load` is `Op<Page, HttpError | RateLimitError>`; both errors are classes with a literal `name`, and `Page` has a required field. Typed scenarios run in ESLint 10 with typescript-eslint and a project service over `test/fixtures/typed`.

```gherkin
@rule:no-retry-if @catalogue:21 @typed @QG-12 @Q17 @Q87
Feature: no-retry-if

  Scenario: typed: a predicate that takes every error of the op is renamed to retryOnError
    Given `retryIf` is a predicate over `HttpError | RateLimitError` on `load`
    Or the same shape over an op marked Idempotent whose errors include TimeoutLimitError
    Or `retry` is imported under another name, or reached as a member of a namespace import
    Or `retry` is imported from `@better-effect/kit/schedule`
    Then it reports `retryIfTakesError` on the key and the fix renames only the key to `retryOnError`

  Scenario: typed: the fix keeps the form of the key
    Given the key is written in single or double quotes, bracketed as a string, as a method, or as a shorthand
    Then the fix keeps the quotes, the brackets and the method, and a shorthand becomes `retryOnError: retryIf`

  Scenario: typed: a predicate that does not fit retryOnError is reported without a fix
    Given a predicate over one error of two, written inline or declared in the file
    Or a predicate over every error that returns a number
    Then it reports `retryIfDoesNotFitRetryOnError` on the key, with no fix and no suggestion

  Scenario: typed: retryOnError is already set
    Given the options also hold `retryOnError`, before or after `retryIf`
    Then it reports `retryOnErrorAlreadySet` on the key, with no fix and no suggestion

  Scenario: typed: the options may hold retryOnError out of sight
    Given the options also hold a spread element, or a bracketed key that is not a string literal
    Then it reports `retryIfTakesError` with no fix and no suggestion

  Scenario: [regression] typed: a retryIf key written twice is reported without a fix
    Given `retryIf` over every error of the op, and after it a second bare `retryIf` whose predicate takes the value
    Given the same with the second key written in quotes, as `'retryIf'`
    Given the same with the second key bracketed as a string literal, as `['retryIf']`
    Then it reports `retryIfTakesError` once, on the first `retryIf` key, with no fix and no suggestion
    And no fix is offered because JavaScript keeps the last key, so renaming the first would revive an overwritten predicate

  Scenario: typed valid: the predicate takes the value, or the types do not prove the channel
    Given a predicate whose parameter is typed by its context, or is the value type
    Or the value and the error are the same class, even on an op whose value is HttpError
    Or the op is typed any, or the parameter is unknown or untyped, or the op never fails
    Or the parameter is a supertype of the errors, such as Error
    Then nothing is reported

  Scenario: typed valid: the predicate may be meant for the value
    Given a predicate with two call signatures, whether or not it fits retryIf
    Or a predicate with one signature that fits retryIf, because its parameter is a supertype of the value
    Or an op that never succeeds
    Then nothing is reported

  Scenario: typed valid: not the call this rule judges
    Given `retry` of another @better-effect package with the signature of schedule's
    Or a `retry` of another module, a local function `retry`, or a parameter that shadows the import
    Or options that are not an object literal, a missing argument, empty options
    Or `retryIf: undefined`, or a `retryIf` value that cannot be called
    Then nothing is reported and nothing throws

  Scenario: exceptional: no type information
    Given ESLint without a project service, and oxlint
    When the rule runs on an error predicate under retryIf, and on `retry()`
    Then nothing is reported and nothing throws

  Scenario: the rule takes no options
    When ESLint loads the rule with no option, it accepts the configuration
    And with any option it refuses it

  Scenario: the report texts come from the catalogue
    Then the rule holds exactly the messages of its catalogue row, for the three message ids above
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { messagesOf } from '../../src/catalogue.ts';
import { noRetryIfRule } from '../../src/rules/no-retry-if.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const NAME = 'no-retry-if';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const IMPORT_RETRY = "import { retry } from '@better-effect/schedule';";

const DECLARATIONS: readonly string[] = [
  "import type { Op } from '@better-effect/core';",
  'interface Page { readonly title: string }',
  "class HttpError extends Error { readonly name = 'HttpError' as const; readonly status: number = 500 }",
  "class RateLimitError extends Error { readonly name = 'RateLimitError' as const }",
  'declare const load: Op<Page, HttpError | RateLimitError>;',
];

/** A source with schedule's `retry`, the shared declarations and the given rows. */
const source = (...rows: readonly string[]): string =>
  lines(IMPORT_RETRY, ...DECLARATIONS, ...rows);

/** C2: a predicate that takes every error of `load`. */
const TAKES_ERRORS = '(outcome: HttpError | RateLimitError) => true';

/** The call that retries `load` three times under the given extra options. */
const retried = (options: string, callee: string = 'retry', target: string = 'load'): string =>
  `export const safe = ${callee}(${target}, { times: 3, ${options} });`;

/** An expected report at the first place `key` occurs in `code`. */
function reportOn(messageId: string, code: string, key: string): InvalidCase['errors'][number] {
  const before = code.slice(0, code.indexOf(key)).split('\n');
  return reportAt(messageId, before.length, (before.at(-1) ?? '').length + 1);
}

/** A reported source; `fixed` is the source after the autofix, or null when there must be no fix. */
function reported(
  scenario: string,
  messageId: string,
  code: string,
  key: string,
  fixed: string | null,
): InvalidCase {
  return {
    name: `[no-retry-if] ${scenario}`,
    code,
    errors: [reportOn(messageId, code, key)],
    output: fixed,
  };
}

function accepted(scenario: string, code: string): ValidCase {
  return { name: `[no-retry-if] ${scenario}`, code };
}

/** A source that is fixed by renaming the one occurrence of `key`. */
function renamed(scenario: string, code: string, key: string, renamedKey: string): InvalidCase {
  return reported(
    scenario,
    'retryIfTakesError',
    code,
    key,
    code.replace(key, () => renamedKey),
  );
}

const MARKED: readonly string[] = [
  "import type { Idempotent, TimeoutLimitError } from '@better-effect/core';",
  'declare const marked: Op<Page, HttpError | TimeoutLimitError> & Idempotent;',
];

const RENAME = 'typed: a predicate that takes every error of the op is renamed to retryOnError';
const FORMS = 'typed: the fix keeps the form of the key';
const NO_FIT = 'typed: a predicate that does not fit retryOnError is reported without a fix';
const ALREADY = 'typed: retryOnError is already set';
const HIDDEN = 'typed: the options may hold retryOnError out of sight';
const TWICE = '[regression] typed: a retryIf key written twice is reported without a fix';

/** The ways to write the second `retryIf` key of an options object, by name. */
const SECOND_KEYS: readonly (readonly [string, string])[] = [
  ['bare', 'retryIf'],
  ['quoted', "'retryIf'"],
  ['bracketed', "['retryIf']"],
];

const invalid: readonly InvalidCase[] = [
  renamed(`${RENAME} (C2)`, source(retried(`retryIf: ${TAKES_ERRORS}`)), 'retryIf', 'retryOnError'),
  renamed(
    `${RENAME} (C14, a marked op)`,
    source(
      ...MARKED,
      retried('retryIf: (outcome: HttpError | TimeoutLimitError) => true', 'retry', 'marked'),
    ),
    'retryIf:',
    'retryOnError:',
  ),
  renamed(
    `${RENAME} (an aliased import)`,
    lines(
      "import { retry as again } from '@better-effect/schedule';",
      ...DECLARATIONS,
      retried(`retryIf: ${TAKES_ERRORS}`, 'again'),
    ),
    'retryIf',
    'retryOnError',
  ),
  renamed(
    `${RENAME} (a namespace member)`,
    lines(
      "import * as schedule from '@better-effect/schedule';",
      ...DECLARATIONS,
      retried(`retryIf: ${TAKES_ERRORS}`, 'schedule.retry'),
    ),
    'retryIf',
    'retryOnError',
  ),
  renamed(
    `${RENAME} (the kit subpath)`,
    lines(
      "import { retry } from '@better-effect/kit/schedule';",
      ...DECLARATIONS,
      retried(`retryIf: ${TAKES_ERRORS}`),
    ),
    'retryIf',
    'retryOnError',
  ),
  renamed(
    `${FORMS} (single quotes)`,
    source(retried(`'retryIf': ${TAKES_ERRORS}`)),
    "'retryIf'",
    "'retryOnError'",
  ),
  renamed(
    `${FORMS} (double quotes)`,
    source(retried(`"retryIf": ${TAKES_ERRORS}`)),
    '"retryIf"',
    '"retryOnError"',
  ),
  reported(
    `${FORMS} (a bracketed string)`,
    'retryIfTakesError',
    source(retried(`['retryIf']: ${TAKES_ERRORS}`)),
    "'retryIf'",
    source(retried(`['retryOnError']: ${TAKES_ERRORS}`)),
  ),
  renamed(
    `${FORMS} (a method)`,
    source(retried('retryIf(outcome: HttpError | RateLimitError) { return true; }')),
    'retryIf',
    'retryOnError',
  ),
  reported(
    `${FORMS} (a shorthand)`,
    'retryIfTakesError',
    source(`const retryIf = ${TAKES_ERRORS};`, retried('retryIf')),
    'retryIf });',
    source(`const retryIf = ${TAKES_ERRORS};`, retried('retryOnError: retryIf')),
  ),
  reported(
    `${NO_FIT} (C1, one error of two)`,
    'retryIfDoesNotFitRetryOnError',
    source(retried('retryIf: (failure: RateLimitError) => true')),
    'retryIf',
    null,
  ),
  reported(
    `${NO_FIT} (C9, a declared function)`,
    'retryIfDoesNotFitRetryOnError',
    source(
      'function isTransient(outcome: RateLimitError): boolean { return true; }',
      retried('retryIf: isTransient'),
    ),
    'retryIf',
    null,
  ),
  reported(
    `${NO_FIT} (C13, returns a number)`,
    'retryIfDoesNotFitRetryOnError',
    source(retried('retryIf: (outcome: HttpError | RateLimitError) => 1')),
    'retryIf',
    null,
  ),
  reported(
    `${ALREADY} (before retryIf)`,
    'retryOnErrorAlreadySet',
    source(retried(`retryOnError: 'HttpError', retryIf: ${TAKES_ERRORS}`)),
    'retryIf',
    null,
  ),
  reported(
    `${ALREADY} (after retryIf)`,
    'retryOnErrorAlreadySet',
    source(retried(`retryIf: ${TAKES_ERRORS}, retryOnError: 'HttpError'`)),
    'retryIf',
    null,
  ),
  reported(
    `${HIDDEN} (a spread)`,
    'retryIfTakesError',
    source(
      'declare const extra: { delay?: number };',
      retried(`...extra, retryIf: ${TAKES_ERRORS}`),
    ),
    'retryIf',
    null,
  ),
  reported(
    `${HIDDEN} (an opaque key)`,
    'retryIfTakesError',
    source("declare const key: 'delay';", retried(`[key]: 1, retryIf: ${TAKES_ERRORS}`)),
    'retryIf',
    null,
  ),
  ...SECOND_KEYS.map(([form, second]) =>
    reported(
      `${TWICE} (${form})`,
      'retryIfTakesError',
      source(retried(`retryIf: ${TAKES_ERRORS}, ${second}: (page: Page) => page.title === ''`)),
      'retryIf',
      null,
    ),
  ),
];

const UNPROVEN =
  'typed valid: the predicate takes the value, or the types do not prove the channel';
const FOR_VALUE = 'typed valid: the predicate may be meant for the value';
const OTHER_CALL = 'typed valid: not the call this rule judges';

const STATUS_PREDICATE = '(value: HttpError) => value.status === 503';

const DETAILED: readonly string[] = [
  "class DetailedHttpError extends HttpError { readonly detail: string = '' }",
  'declare const detailed: Op<DetailedHttpError, HttpError>;',
];

const valid: readonly ValidCase[] = [
  accepted(
    `${UNPROVEN} (C3, typed by context)`,
    source(retried('retryIf: (outcome) => outcome instanceof HttpError')),
  ),
  accepted(
    `${UNPROVEN} (C4, the value type)`,
    source(retried("retryIf: (page: Page) => page.title === ''")),
  ),
  accepted(
    `${UNPROVEN} (C5, the value is HttpError)`,
    source(
      'declare const valueOp: Op<HttpError, RateLimitError>;',
      retried(`retryIf: ${STATUS_PREDICATE}`, 'retry', 'valueOp'),
    ),
  ),
  accepted(
    `${UNPROVEN} (C6, one class on both channels)`,
    source(
      'declare const twice: Op<HttpError, HttpError>;',
      retried('retryIf: (value: HttpError) => true', 'retry', 'twice'),
    ),
  ),
  accepted(
    `${UNPROVEN} (C7, an op typed any)`,
    source(
      'declare const loose: Op<any, any>;',
      retried('retryIf: (value: HttpError) => true', 'retry', 'loose'),
    ),
  ),
  accepted(
    `${UNPROVEN} (C8, an unknown parameter)`,
    source(retried('retryIf: (value: unknown) => true')),
  ),
  accepted(
    `${UNPROVEN} (C10, an untyped parameter)`,
    source('function untyped(outcome) { return true; }', retried('retryIf: untyped')),
  ),
  accepted(
    `${UNPROVEN} (C11, an op that never fails)`,
    source(
      'declare const sure: Op<Page>;',
      retried('retryIf: (failure: RateLimitError) => true', 'retry', 'sure'),
    ),
  ),
  accepted(
    `${UNPROVEN} (C12, a supertype of the errors)`,
    source(retried('retryIf: (failure: Error) => true')),
  ),
  accepted(
    `${FOR_VALUE} (C16, two signatures that fit retryIf)`,
    source(
      'declare const eitherChannel: ((subject: HttpError | RateLimitError) => boolean) & ((subject: Page) => boolean);',
      retried('retryIf: eitherChannel'),
    ),
  ),
  accepted(
    `${FOR_VALUE} (C17, a supertype of the value)`,
    source(...DETAILED, retried(`retryIf: ${STATUS_PREDICATE}`, 'retry', 'detailed')),
  ),
  accepted(
    `${FOR_VALUE} (C18, two signatures that do not fit retryIf)`,
    source(
      'declare const oddEither: ((subject: HttpError | RateLimitError) => boolean) & ((subject: Page) => number);',
      retried('retryIf: oddEither'),
    ),
  ),
  accepted(
    `${FOR_VALUE} (C19, an op that never succeeds)`,
    source(
      'declare const broken: Op<never, HttpError>;',
      retried('retryIf: (failure: HttpError) => true', 'retry', 'broken'),
    ),
  ),
  accepted(
    `${OTHER_CALL} (C15, another @better-effect package)`,
    lines(
      "import { retry } from '@better-effect/wire';",
      ...DECLARATIONS,
      retried(`retryIf: ${TAKES_ERRORS}`),
    ),
  ),
  accepted(
    `${OTHER_CALL} (another module)`,
    lines(
      "import { retry } from './local-retry.ts';",
      ...DECLARATIONS,
      retried(`retryIf: ${TAKES_ERRORS}`),
    ),
  ),
  accepted(
    `${OTHER_CALL} (a local function)`,
    lines(
      ...DECLARATIONS,
      'declare function retry<A, E>(target: Op<A, E>, options: { readonly times: number; readonly retryIf?: (value: A) => boolean; readonly retryOnError?: (error: E) => boolean }): void;',
      retried(`retryIf: ${TAKES_ERRORS}`),
    ),
  ),
  accepted(
    `${OTHER_CALL} (a parameter that shadows the import)`,
    source(
      'type Retry = typeof retry;',
      'export function wrapped(retry: Retry) {',
      `  return retry(load, { times: 3, retryIf: ${TAKES_ERRORS} });`,
      '}',
    ),
  ),
  accepted(
    `${OTHER_CALL} (options that are not a literal)`,
    source(
      `const options = { times: 3, retryIf: ${TAKES_ERRORS} };`,
      'export const safe = retry(load, options);',
    ),
  ),
  accepted(`${OTHER_CALL} (no argument)`, source('export const safe = retry();')),
  accepted(`${OTHER_CALL} (no options)`, source('export const safe = retry(load);')),
  accepted(`${OTHER_CALL} (empty options)`, source('export const safe = retry(load, {});')),
  accepted(`${OTHER_CALL} (retryIf is undefined)`, source(retried('retryIf: undefined'))),
  accepted(`${OTHER_CALL} (retryIf cannot be called)`, source(retried("retryIf: 'always'"))),
];

// Type information: the typed table runs in ESLint only (projectService against test/fixtures/typed).
runRuleCases(NAME, noRetryIfRule, { valid, invalid }, { hosts: ['eslint'], typed: true });

const NO_TYPES = 'exceptional: no type information';

runRuleCases(
  NAME,
  noRetryIfRule,
  {
    valid: [
      accepted(`${NO_TYPES} (an error predicate)`, source(retried(`retryIf: ${TAKES_ERRORS}`))),
      accepted(`${NO_TYPES} (no argument)`, source('export const safe = retry();')),
    ],
    invalid: [],
  },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-retry-if beyond the case tables', () => {
  it('[no-retry-if] the rule takes no options', () => {
    expect(acceptsOptions(NAME, noRetryIfRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noRetryIfRule, [{}])).toBe(false);
  });

  it('[no-retry-if] the report texts come from the catalogue', () => {
    expect(Object.keys(messagesOf(NAME))).toEqual([
      'retryIfTakesError',
      'retryIfDoesNotFitRetryOnError',
      'retryOnErrorAlreadySet',
    ]);
    expect(noRetryIfRule.meta?.messages).toEqual(messagesOf(NAME));
  });
});
