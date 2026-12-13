// Behaviour of `@better-effect/disable-needs-reason`, under the ESLint and the oxlint RuleTester.
//
// This BDD description is the source the unit tests are written from. Each case below is one
// criterion of issue #337 (DR-01 to DR-16). Valid: a disable with a rule name and a reason, an
// enable comment, prose, a string and a doc comment are accepted. Invalid: a disable without a
// rule name, without a reason, or with a dash that is no reason mark is reported.
// Exceptional: dashes glued to text and three dashes are no reason mark.

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { disableNeedsReasonRule } from '../../src/rules/disable-needs-reason.ts';

const NAME = 'disable-needs-reason';
const lines = (...rows: string[]): string => rows.join('\n');

const valid: readonly ValidCase[] = [
  {
    name: '[DR-01] a next-line disable with a rule and a reason is accepted',
    code: lines(
      '// eslint-disable-next-line no-console -- the CLI prints to stdout',
      'console.log(1);',
    ),
  },
  {
    name: '[DR-02] a block disable of two rules with a reason is accepted',
    code: '/* eslint-disable no-console, no-debugger -- a debug script */',
  },
  {
    name: '[DR-03] a same-line disable with a reason is accepted',
    code: 'console.log(1); // eslint-disable-line no-console -- the CLI prints to stdout',
  },
  {
    name: '[DR-04] the oxlint and rslint forms with a reason are accepted',
    code: lines(
      '// oxlint-disable-next-line no-console -- the CLI prints to stdout',
      '/* rslint-disable no-console -- a debug script */',
    ),
  },
  {
    name: '[DR-05] an enable comment needs no reason',
    code: lines(
      '/* eslint-disable no-console -- a debug script */',
      '/* eslint-enable no-console */',
    ),
  },
  {
    name: '[DR-06] prose, a string and a doc comment are not directives',
    code: lines(
      '// a bare eslint-disable comment is reported',
      "export const text = '// eslint-disable-next-line';",
      '/** eslint-disable */',
    ),
  },
  {
    name: '[DR-07] a reason written in another script is accepted',
    code: '// eslint-disable-next-line no-console -- журнал для оператора',
  },
];

const invalid: readonly InvalidCase[] = [
  {
    name: '[DR-08] a rule without a reason is reported as needsReason',
    code: '// eslint-disable-next-line no-console',
    errors: [{ messageId: 'needsReason', line: 1 }],
  },
  {
    name: '[DR-09] a reason without a rule is reported as needsRule',
    code: '// eslint-disable-next-line -- the CLI prints to stdout',
    errors: [{ messageId: 'needsRule', line: 1 }],
  },
  {
    name: '[DR-10] a bare next-line disable reports needsRule and needsReason on its line',
    code: lines('const a = 1;', '// eslint-disable-next-line', 'console.log(a);'),
    errors: [
      { messageId: 'needsRule', line: 2 },
      { messageId: 'needsReason', line: 2 },
    ],
  },
  {
    name: '[DR-11] a bare block disable reports needsRule and needsReason',
    code: '/* eslint-disable */',
    errors: [
      { messageId: 'needsRule', line: 1 },
      { messageId: 'needsReason', line: 1 },
    ],
  },
  {
    name: '[DR-12] a bare same-line disable reports needsRule and needsReason',
    code: 'console.log(1); // eslint-disable-line',
    errors: [
      { messageId: 'needsRule', line: 1 },
      { messageId: 'needsReason', line: 1 },
    ],
  },
  {
    name: '[DR-13] dashes with nothing after them give no reason',
    code: '// oxlint-disable-next-line no-console --',
    errors: [{ messageId: 'needsReason', line: 1 }],
  },
  {
    name: '[DR-14] the oxlint form without a reason is reported',
    code: '// oxlint-disable-next-line no-console',
    errors: [{ messageId: 'needsReason', line: 1 }],
  },
  {
    name: '[DR-15] dashes glued to text are no reason mark',
    code: '// oxlint-disable-next-line no-console--the CLI prints',
    errors: [{ messageId: 'needsReason', line: 1 }],
  },
  {
    name: '[DR-16] three dashes are no reason mark',
    code: '// eslint-disable-next-line no-console --- the CLI prints',
    errors: [{ messageId: 'needsReason', line: 1 }],
  },
];

runRuleCases(NAME, disableNeedsReasonRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
