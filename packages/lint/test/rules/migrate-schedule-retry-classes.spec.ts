import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { keepingComments } from '../../src/kit/keep-comments.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';

const EFFECT = "import { Effect } from 'effect';";
const messageTest = (size: number): string =>
  `(e) => e.message.includes('${'a'.repeat(size - 29)}')`;
const AT_LIMIT = messageTest(80);
const PAST_LIMIT = messageTest(81);

const lines = (...rows: string[]): string => rows.join('\n');

const retried = (predicate: string, declared: readonly string[]): string =>
  lines(EFFECT, ...declared, `Effect.retry(x, { times: 3, while: ${predicate} });`);

const mapped = (
  name: string,
  predicate: string,
  retryOnError: string,
  ...declared: string[]
): InvalidCase => ({
  name,
  code: retried(predicate, declared),
  errors: [report('autoRetry')],
  output: lines(EFFECT, ...declared, `retry(x, { times: 3, retryOnError: ${retryOnError} });`),
});

const refused = (
  name: string,
  predicate: string,
  label: string,
  ...declared: string[]
): InvalidCase => ({
  name,
  code: retried(predicate, declared),
  errors: [report('fallbackPredicate', { predicate: label })],
  output: null,
});

const invalid: InvalidCase[] = [
  mapped(
    '[MSR-01] a const predicate of the file names the one class it retries',
    'isTransient',
    "'Unavailable'",
    "const isTransient = (e) => e._tag === 'Unavailable';",
  ),
  mapped(
    '[MSR-02] a function predicate of the file names each class it retries',
    'retryTransient',
    "['Unavailable', 'Timeout']",
    "function retryTransient(e) { return e._tag === 'Unavailable' || e._tag === 'Timeout'; }",
  ),
  mapped(
    '[MSR-03] a class that is compared twice is named once',
    "(e) => 'Busy' === e.name || (e._tag === 'Busy')",
    "'Busy'",
  ),
  mapped(
    '[MSR-04] [regression] a predicate that names the permanent classes stays as written',
    "(e) => e._tag !== 'NotFound' && !(e._tag === 'Denied')",
    "(e) => e._tag !== 'NotFound' && !(e._tag === 'Denied')",
  ),
  mapped(
    '[MSR-05] [regression] an instanceof test stays as written',
    '(e) => e instanceof Unavailable',
    '(e) => e instanceof Unavailable',
  ),
  mapped(
    '[MSR-06] [regression] a comparison of the transient flag stays as written',
    '(e) => e.transient === true',
    '(e) => e.transient === true',
  ),
  mapped(
    '[MSR-07] [regression] isTransient of core stays as written',
    'isTransient',
    'isTransient',
    "import { isTransient } from '@better-effect/core';",
  ),
  refused(
    '[MSR-08] a predicate that reads another field is reported',
    '(e) => e.status >= 500',
    '(e) => e.status >= 500',
  ),
  refused(
    '[MSR-09] a class that holds both kinds of failure is reported',
    "(e) => e._tag === 'HttpError' && e.status >= 500",
    "(e) => e._tag === 'HttpError' && e.status >= 500",
  ),
  refused(
    '[MSR-10] a predicate from another module is reported',
    'isTransient',
    'isTransient',
    "import { isTransient } from './errors.ts';",
  ),
  refused(
    '[MSR-11] a predicate that can be assigned again is reported',
    'isTransient',
    'isTransient',
    "let isTransient = (e) => e._tag === 'Unavailable';",
  ),
  refused(
    '[MSR-12] the tag of another value is reported',
    "(e) => other._tag === 'Unavailable'",
    "(e) => other._tag === 'Unavailable'",
  ),
  refused(
    '[MSR-13] an async predicate is reported',
    "async (e) => e._tag === 'Unavailable'",
    "async (e) => e._tag === 'Unavailable'",
  ),
  refused(
    '[MSR-14] a predicate of 81 characters is cut after 80 in the report',
    PAST_LIMIT,
    `${PAST_LIMIT.slice(0, 80)}…`,
  ),
  mapped(
    '[MSR-17] parentheses and a type assertion do not hide the class',
    "((e) => (e._tag as string) === 'Busy')",
    "'Busy'",
  ),
  mapped(
    '[MSR-18] a tag that is read with a string key names its class',
    "(e) => e['_tag'] === 'Busy'",
    "'Busy'",
  ),
  refused(
    '[MSR-19] an optional tag read is reported',
    "(e) => e?._tag === 'Busy'",
    "(e) => e?._tag === 'Busy'",
  ),
  refused(
    '[MSR-20] a destructured parameter is reported',
    "({ _tag }) => _tag === 'Busy'",
    "({ _tag }) => _tag === 'Busy'",
  ),
  {
    name: '[MSR-21] a parameter that hides the predicate of the file is reported',
    code: lines(
      EFFECT,
      "const isTransient = (e) => e._tag === 'Busy';",
      'const make = (isTransient) => Effect.retry(x, { times: 3, while: isTransient });',
    ),
    errors: [report('fallbackPredicate', { predicate: 'isTransient' })],
    output: null,
  },
  {
    name: '[MSR-22] a comment in a replaced predicate moves in front of the statement',
    code: retried("(e) => /* busy */ e._tag === 'Busy'", []),
    errors: [report('autoRetry')],
    output: lines(EFFECT, "/* busy */ retry(x, { times: 3, retryOnError: 'Busy' });"),
  },
  refused(
    '[MSR-23] a predicate with more than one statement is reported',
    "(e) => { log(e); return e._tag === 'Busy'; }",
    "(e) => { log(e); return e._tag === 'Busy'; }",
  ),
  mapped(
    '[MSR-24] [regression] a class name next to the transient flag stays as written',
    "(e) => e._tag === 'Busy' || e.transient",
    "(e) => e._tag === 'Busy' || e.transient",
  ),
  refused(
    '[MSR-25] a type-only import of isTransient is reported',
    'isTransient',
    'isTransient',
    "import type { isTransient } from '@better-effect/core';",
  ),
  mapped(
    '[MSR-26] [regression] isTransient of a core namespace stays as written',
    'core.isTransient',
    'core.isTransient',
    "import * as core from '@better-effect/core';",
  ),
  refused('[MSR-27] a predicate made by a call is reported', 'make()', 'make()'),
  refused('[MSR-28] a predicate of 80 characters is whole in the report', AT_LIMIT, AT_LIMIT),
  refused(
    '[MSR-29] a predicate on two lines is one line in the report',
    '(e) =>\n  e.status >= 500',
    '(e) => e.status >= 500',
  ),
  {
    name: '[MSR-30] [regression] a schedule that cannot be read is reported before the predicate',
    code: lines(
      EFFECT,
      'Effect.retry(x, { times: 3, while: (e) => e.status >= 500, schedule: custom });',
    ),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  mapped(
    '[MSR-31] [regression] an instanceof test of a qualified class stays as written',
    '(e) => e instanceof Errors.Unavailable',
    '(e) => e instanceof Errors.Unavailable',
  ),
  mapped(
    '[MSR-32] [regression] a transient flag that is read with a string key stays as written',
    "(e) => e['transient'] === true",
    "(e) => e['transient'] === true",
  ),
  mapped(
    '[MSR-33] [regression] a transient flag on the right of a comparison stays as written',
    '(e) => true === e.transient',
    '(e) => true === e.transient',
  ),
  mapped(
    '[MSR-34] [regression] a predicate that is a constant boolean stays as written',
    '() => true',
    '() => true',
  ),
  mapped(
    '[MSR-35] [regression] isTransient of core under another name stays as written',
    'retryable',
    'retryable',
    "import { isTransient as retryable } from '@better-effect/core';",
  ),
  mapped(
    '[MSR-36] [regression] a call of isTransient of core with the error stays as written',
    "(e) => e._tag === 'Busy' || isTransient(e)",
    "(e) => e._tag === 'Busy' || isTransient(e)",
    "import { isTransient } from '@better-effect/core';",
  ),
  mapped(
    '[MSR-37] [regression] a const that holds isTransient of core stays as written',
    'retryable',
    'retryable',
    "import { isTransient } from '@better-effect/core';",
    'const retryable = isTransient;',
  ),
  refused(
    '[MSR-38] a tag that is looked up in a list is reported',
    "(e) => ['Unavailable', 'Timeout'].includes(e._tag)",
    "(e) => ['Unavailable', 'Timeout'].includes(e._tag)",
  ),
  refused(
    '[MSR-39] a tag that is compared with a name is reported',
    '(e) => e._tag === UNAVAILABLE',
    '(e) => e._tag === UNAVAILABLE',
  ),
  refused(
    '[MSR-40] a const that holds another predicate of the file is reported',
    'retryable',
    'retryable',
    "const isTransient = (e) => e._tag === 'Busy';",
    'const retryable = isTransient;',
  ),
  mapped(
    '[MSR-41] a non-null assertion and satisfies do not hide the class',
    "(e) => (e!._tag satisfies string) === 'Busy'",
    "'Busy'",
  ),
  refused(
    '[MSR-42] a call of isTransient of core with another value is reported',
    '(e) => isTransient(other)',
    '(e) => isTransient(other)',
    "import { isTransient } from '@better-effect/core';",
  ),
  mapped(
    '[MSR-43] [regression] an instanceof test of a class read with a string key stays as written',
    "(e) => e instanceof Errors['Unavailable']",
    "(e) => e instanceof Errors['Unavailable']",
  ),
];

runRuleCases(
  'migrate-schedule',
  keepingComments(migrateScheduleRule),
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
