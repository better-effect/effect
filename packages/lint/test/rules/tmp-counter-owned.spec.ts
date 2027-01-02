import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateLoggingRule } from '../../src/rules/migrate-logging.ts';

const filename = join(dirname(fileURLToPath(import.meta.url)), 'counter-sample.ts');
const SENT = "Metric.counter('sent', { incremental: true })";
const update = (operand: string): string => `await use(Metric.update(${operand}, 3));`;

const source = (top: readonly string[], body: string): string =>
  [
    "import { op } from '@better-effect/core';",
    "import { Metric } from 'effect';",
    ...top,
    "export const work = op('work')(async ({ use }) => {",
    `  ${body}`,
    '});',
  ].join('\n');

type Row = readonly [top: readonly string[], body: string, reports: readonly string[]];

const ONE = ['manualCounter'];
const STRAY = ['manualMetricUpdate'];
const NONE: readonly string[] = [];
const held = `const sent = ${SENT};`;
const object = `const all = { sent: ${SENT} };`;
const inClass = (field: string, operand: string): string =>
  `class Billing { ${field}; run = op('run')(async ({ use }) => { ${update(operand)} }); }`;

const ROWS: readonly Row[] = [
  [[object], update('all.sent'), ONE],
  [["const all = { size: Metric.gauge('size') };"], update('all.size'), NONE],
  [[`class All { static sent = ${SENT}; }`], update('All.sent'), ONE],
  [[`const sent = ${SENT} satisfies object;`], update('sent'), ONE],
  [[held, 'const other = sent;'], update('other'), ONE],
  [[held], 'await use(Metric.update(3)(sent));', ONE],
  [[`const sent = ${SENT}.pipe(Metric.withAttributes({ route: 'a' }));`], update('sent'), ONE],
  [[object, 'const { sent } = all;'], update('sent'), ONE],
  [[`const { sent } = { sent: ${SENT} };`], 'await use(Metric.modify(sent, 3));', ONE],
  [['let sent;', `sent = ${SENT};`], update('sent'), ONE],
  [
    [`const sent = globalThis.test ? ${SENT} : Metric.counter('b');`],
    update('sent'),
    ['manualCounter', 'manualCounter'],
  ],
  [[`const all = Object.freeze({ sent: ${SENT} });`], update('all.sent'), ONE],
  [[`const make = () => ${SENT};`, 'const sent = make();'], update('sent'), ONE],
  [[`const all = [${SENT}];`], update('all[0]'), ONE],
  [[`const base = { sent: ${SENT} };`, 'const all = { ...base };'], update('all.sent'), ONE],
  [[object], update('all?.sent'), ONE],
  [[inClass(`sent = ${SENT}`, 'this.sent')], '', ONE],
  [[inClass(`#sent = ${SENT}`, 'this.#sent')], '', ONE],
  [
    [`class All { static sent = ${SENT}; static run = () => Metric.update(this.sent, 3); }`],
    '',
    ONE,
  ],
  [[`class All { sent = ${SENT}; }`, 'const all = new All();'], update('all.sent'), ONE],
  [[object], update("all['sent']"), ONE],
  [[`const all = { in: { sent: ${SENT} } } as const;`], update('all.in.sent'), ONE],
  [[object], update("Metric.withAttributes(all.sent, { a: 'a' })"), ONE],
  [[`export ${held}`], update('sent'), ONE],
  [["import * as all from './all.ts';"], update('all.sent'), STRAY],
  [["import { sent } from './all.ts';", 'const all = { sent };'], update('all.sent'), STRAY],
  [
    ["import { size } from './all.ts';", `const all = { sent: ${SENT}, size };`],
    update('all.size'),
    ['manualCounter', 'manualMetricUpdate'],
  ],
  [[], `const run = (sent) => Metric.update(sent, 3);`, STRAY],
  [['const a = b;', 'const b = a;'], update('a'), STRAY],
];

runRuleCases(
  'migrate-logging',
  migrateLoggingRule,
  {
    valid: ROWS.filter(([, , reports]) => reports.length === 0).map(([top, body]) => ({
      name: `${top.join(' ')} ${body}`,
      code: source(top, body),
      filename,
    })),
    invalid: ROWS.filter(([, , reports]) => reports.length > 0).map(([top, body, reports]) => ({
      name: `${top.join(' ')} ${body}`,
      code: source(top, body),
      filename,
      errors: reports.map((messageID) => report(messageID)),
      output: null,
    })),
  },
  { hosts: ['eslint', 'oxlint'] },
);
