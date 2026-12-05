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
    expect(Object.keys(messagesOf(NAME))).toStrictEqual([
      'retryIfTakesError',
      'retryIfDoesNotFitRetryOnError',
      'retryOnErrorAlreadySet',
    ]);
    expect(noRetryIfRule.meta?.messages).toStrictEqual(messagesOf(NAME));
  });
});
