import { noCommentsRule } from '../../src/rules/no-comments.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

type Row = readonly [name: string, directive: string, result: string];

const FILE = 'packages/demo/src/sample.ts';
const CODE = 'export const run: number = true;';
const PLAIN = '// @ts-expect-error the value is text';
const MARKED = '// @ts-expect-error -- the value is text';

const caseOf = (name: string, code: string, messageId: string, output: string | null) => ({
  name,
  code,
  filename: FILE,
  errors: [reportAt(messageId, 1, 1)],
  output,
});

const REPAIRED: readonly Row[] = [
  ['[NCT-01] plain text becomes the reason', PLAIN, MARKED],
  ['[NCT-02] a dash before the text goes away', '// @ts-expect-error - the value is text', MARKED],
  ['[NCT-03] a colon before the text goes away', '// @ts-expect-error : the value is text', MARKED],
  ['[NCT-04] two dashes on the text go away', '// @ts-expect-error --the value is text', MARKED],
  ['[NCT-05] a long dash goes away', '// @ts-expect-error \u2014 the value is text', MARKED],
  [
    '[NCT-06] a minus sign stays',
    '// @ts-expect-error -1 is low',
    '// @ts-expect-error -- -1 is low',
  ],
  [
    '[NCT-07] a block directive',
    '/* @ts-expect-error a flag */',
    '/* @ts-expect-error -- a flag */',
  ],
  ['[NCT-08] wide spaces', '//@ts-expect-error   a flag', '//@ts-expect-error -- a flag'],
  ['[NCT-09] an error code is text', '// @ts-expect-error TS2322', '// @ts-expect-error -- TS2322'],
  [
    '[NCT-10] inner dashes stay',
    '// @ts-expect-error a--b // c',
    '// @ts-expect-error -- a--b // c',
  ],
  [
    '[NCT-21] three dashes before the text go away',
    '// @ts-expect-error --- a flag',
    '// @ts-expect-error -- a flag',
  ],
  [
    '[NCT-22] two colons before the text go away',
    '// @ts-expect-error :: a flag',
    '// @ts-expect-error -- a flag',
  ],
  [
    '[NCT-23] an en dash before the text goes away',
    '// @ts-expect-error \u2013 a flag',
    '// @ts-expect-error -- a flag',
  ],
  [
    '[NCT-24] two long dashes before the text go away',
    '// @ts-expect-error \u2014\u2014 a flag',
    '// @ts-expect-error -- a flag',
  ],
  [
    '[NCT-25] a minus sign on a word stays',
    '// @ts-expect-error -x is a flag',
    '// @ts-expect-error -- -x is a flag',
  ],
];

const KEPT: readonly Row[] = [
  ['[NCT-11] [regression] no text', '// @ts-expect-error', 'directiveReason'],
  ['[NCT-12] [regression] only a reason mark', '// @ts-expect-error --', 'directiveReason'],
  ['[NCT-13] [regression] only marks', '// @ts-expect-error ...', 'directiveReason'],
  [
    '[NCT-14] [regression] a lint disable',
    '// rslint-disable-next-line no-x why',
    'directiveReason',
  ],
  ['[NCT-15] [regression] two lines', '/* @ts-expect-error a\n flag */', 'directiveReason'],
  ['[NCT-16] [regression] a colon on the word', '// @ts-expect-error: a flag', 'comment'],
  ['[NCT-17] [regression] another directive', '// @ts-ignore a flag', 'comment'],
];

const under = (directive: string, lineBreak = '\n'): string => `${directive}${lineBreak}${CODE}`;

const invalid: readonly InvalidCase[] = [
  ...REPAIRED.map(([name, directive, result]) =>
    caseOf(name, under(directive), 'directiveReason', under(result)),
  ),
  ...KEPT.map(([name, directive, messageId]) => caseOf(name, under(directive), messageId, null)),
  caseOf('[NCT-18] Windows lines', under(PLAIN, '\r\n'), 'directiveReason', under(MARKED, '\r\n')),
  {
    ...caseOf('[NCT-19] two directives in one pass', '', 'directiveReason', null),
    code: `${under(PLAIN)}\n  ${PLAIN}\nexport const go: number = true;`,
    errors: [reportAt('directiveReason', 1, 1), reportAt('directiveReason', 3, 3)],
    output: `${under(MARKED)}\n  ${MARKED}\nexport const go: number = true;`,
  },
];

runRuleCases(
  'no-comments',
  noCommentsRule,
  {
    valid: [{ name: '[NCT-20] [regression] a string', code: `export const text = '${PLAIN}';` }],
    invalid,
  },
  { hosts: ['eslint', 'oxlint'] },
);
