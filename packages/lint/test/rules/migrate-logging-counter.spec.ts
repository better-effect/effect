import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateLoggingRule } from '../../src/rules/migrate-logging.ts';

const filename = join(dirname(fileURLToPath(import.meta.url)), 'counter-sample.ts');
const OP = "import { op } from '@better-effect/core';";
const METRIC = "import { Metric } from 'effect';";
const API = "import { metrics } from '@opentelemetry/api';";
const TYPE_API = "import type { metrics } from '@opentelemetry/api';";
const ALIAS = "import { metrics as otelMetrics } from '@opentelemetry/api';";
const METER = "metrics.getMeter('@better-effect/lint')";
const SENT = "const sent = Metric.counter('sent', { incremental: true });";
const MADE = `const sent = ${METER}.createCounter('sent');`;
const ALIASED = "const sent = otelMetrics.getMeter('@better-effect/lint').createCounter('sent');";
const UPDATE = 'await use(Metric.update(sent, 1));';
const COUNT = 'createCounter';
const UP_DOWN = 'createUpDownCounter';

type Rows = readonly string[];

const inOp = (...rows: Rows): Rows => [
  "export const work = op('work')(async ({ use }) => {",
  ...rows.map((row) => `  ${row}`),
  '});',
];
const source = (rows: Rows): string => [OP, METRIC, ...rows].join('\n');
const nested = (inner: string, outer: string): string =>
  `await use(Metric.update(Metric.withAttributes(Metric.withAttributes(sent, ${inner}), ${outer}), 1));`;

const REWRITES: readonly (readonly [name: string, before: Rows, after: Rows])[] = [
  [
    '[MEC-01] an incremental counter becomes a counter and each update becomes add',
    [SENT, ...inOp(UPDATE, 'await use(Metric.modify(sent, size));')],
    [API, MADE, ...inOp('sent.add(1);', 'sent.add(size);')],
  ],
  [
    '[MEC-02] a counter that is not incremental becomes an up-down counter',
    ["const sent = Metric.counter('sent');", ...inOp('await use(Metric.update(sent, -1));')],
    [API, `const sent = ${METER}.createUpDownCounter('sent');`, ...inOp('sent.add(-1);')],
  ],
  [
    '[MEC-03] the description stays an option and the attributes move to add',
    [
      "const sent = Metric.counter('sent', { incremental: true, description: 'Sent', attributes: { app: 'a' } });",
      ...inOp(UPDATE),
    ],
    [
      API,
      `const sent = ${METER}.createCounter('sent', { description: 'Sent' });`,
      ...inOp("sent.add(1, { app: 'a' });"),
    ],
  ],
  [
    '[MEC-04] the attributes of withAttributes become attributes of add',
    [SENT, ...inOp('await use(Metric.update(Metric.withAttributes(sent, { route }), 1));')],
    [API, MADE, ...inOp('sent.add(1, { route });')],
  ],
  [
    '[MEC-05] an attribute of the update wins over the same attribute of the counter',
    [
      "const sent = Metric.counter('sent', { incremental: true, attributes: { app: 'a', zone: 'z' } });",
      ...inOp("await use(Metric.update(Metric.withAttributes(sent, { app: 'b' }), 1));"),
    ],
    [API, MADE, ...inOp("sent.add(1, { zone: 'z', app: 'b' });")],
  ],
  [
    '[MEC-06] a comment inside the update stays',
    [SENT, ...inOp('await use(Metric.update(sent, /* one */ 1));')],
    [API, MADE, ...inOp('/* one */ sent.add(1);')],
  ],
  [
    '[MEC-07] a taken name metrics gives an import alias',
    [SENT, 'export const metrics = 1;'],
    [
      "import { metrics as otelMetrics } from '@opentelemetry/api';",
      "const sent = otelMetrics.getMeter('@better-effect/lint').createCounter('sent');",
      'export const metrics = 1;',
    ],
  ],
  [
    '[MEC-08] an import of the OpenTelemetry API gains the name',
    ["import { trace } from '@opentelemetry/api';", SENT, 'trace.disable();'],
    ["import { trace, metrics } from '@opentelemetry/api';", MADE, 'trace.disable();'],
  ],
  [
    '[MEC-27] a called amount with constant attributes keeps its order',
    [SENT, ...inOp("await use(Metric.update(Metric.withAttributes(sent, { app: 'a' }), size()));")],
    [API, MADE, ...inOp("sent.add(size(), { app: 'a' });")],
  ],
  [
    '[MEC-32] a parameter with the name metrics gives an import alias',
    [SENT, 'export const count = (metrics) => metrics.length;'],
    [ALIAS, ALIASED, 'export const count = (metrics) => metrics.length;'],
  ],
  [
    '[MEC-33] a type-only import of metrics stays beside the value import',
    [TYPE_API, SENT, 'export type Api = typeof metrics;'],
    [TYPE_API, ALIAS, ALIASED, 'export type Api = typeof metrics;'],
  ],
  [
    '[MEC-34] an empty name, empty options and empty attributes',
    [
      "const sent = Metric.counter('', {});",
      ...inOp('await use(Metric.update(Metric.withAttributes(sent, {}), 1));'),
    ],
    [API, `const sent = ${METER}.createUpDownCounter('');`, ...inOp('sent.add(1);')],
  ],
  [
    '[MEC-35] an update that is the body of an if',
    [SENT, ...inOp('if (ok) await use(Metric.update(sent, 1));')],
    [API, MADE, ...inOp('if (ok) sent.add(1);')],
  ],
  [
    '[MEC-45] called attributes of two calls keep their order',
    [SENT, ...inOp(nested('{ a: f() }', '{ b: g() }'))],
    [API, MADE, ...inOp('sent.add(1, { a: f(), b: g() });')],
  ],
  [
    '[MEC-46] a called attribute that replaces a constant runs in its own place',
    [SENT, ...inOp(nested("{ a: 'x', b: f() }", '{ a: g() }'))],
    [API, MADE, ...inOp('sent.add(1, { b: f(), a: g() });')],
  ],
  [
    '[MEC-47] a comment inside a constant attribute stays once',
    [SENT, ...inOp("await use(Metric.update(Metric.withAttributes(sent, { a: /*x*/ 'a' }), 1));")],
    [API, MADE, ...inOp("/*x*/ sent.add(1, { a: 'a' });")],
  ],
  [
    '[MEC-57] an amount in parentheses',
    [SENT, ...inOp('await use(Metric.update(sent, (size)));')],
    [API, MADE, ...inOp('sent.add(size);')],
  ],
];

type Refusal = readonly [name: string, rows: Rows, reason: string, method: string, held?: string];

const REFUSALS: readonly Refusal[] = [
  ['[MEC-09] an exported counter', [`export ${SENT}`], 'it is exported', COUNT],
  [
    '[MEC-10] a counter in a let',
    ["let sent = Metric.counter('sent');"],
    'no plain `const` holds it',
    UP_DOWN,
  ],
  [
    '[MEC-11] a unit in the attributes',
    ["const sent = Metric.counter('sent', { attributes: { unit: 'By' } });"],
    'its unit is an attribute, and OpenTelemetry takes the unit as an option',
    UP_DOWN,
  ],
  [
    '[MEC-12] a bigint counter',
    ["const sent = Metric.counter('sent', { bigint: true });"],
    'it counts with `bigint`',
    UP_DOWN,
  ],
  ['[MEC-15] a counter that is passed on', [SENT, 'start(sent);'], 'it is used as a value', COUNT],
  [
    '[MEC-16] an update in a callback that is no op body',
    [SENT, 'export const work = tap(load, () => Metric.update(sent, 1));'],
    '`Metric.update` needs the `await use(...)` of an op body around it',
    COUNT,
  ],
  [
    '[MEC-17] an update whose result is read',
    [SENT, ...inOp(`return ${UPDATE}`)],
    'the result of `Metric.update` is read',
    COUNT,
  ],
  [
    '[MEC-18] a read of the value',
    [SENT, ...inOp('return await use(Metric.value(sent));')],
    '`Metric.value` has no automatic rewrite',
    COUNT,
  ],
  [
    '[MEC-19] attributes in a variable',
    [SENT, ...inOp('await use(Metric.update(Metric.withAttributes(sent, tags), 1));')],
    'its attributes are computed',
    COUNT,
  ],
  [
    '[MEC-26] called attributes before a called amount',
    [SENT, ...inOp('await use(Metric.update(Metric.withAttributes(sent, { id: id() }), size()));')],
    'its attributes run before its amount, and `add` takes the amount first',
    COUNT,
  ],
  [
    '[MEC-36] a next line that calls the result',
    ["const sent = Metric.counter('sent')", '(start)()'],
    'no plain `const` holds it',
    UP_DOWN,
    'counter',
  ],
  [
    '[MEC-37] a counter behind a type assertion',
    ["const sent = Metric.counter('sent') as never;"],
    'no plain `const` holds it',
    UP_DOWN,
    'counter',
  ],
  [
    '[MEC-38] an update of a counter with a non-null mark',
    [SENT, ...inOp('await use(Metric.update(sent!, 1));')],
    'it is used as a value',
    COUNT,
  ],
  [
    '[MEC-39] a type query',
    [SENT, 'export type Sent = typeof sent;'],
    'it is used as a value',
    COUNT,
  ],
  ['[MEC-40] an export list', [SENT, 'export { sent };'], 'it is used as a value', COUNT],
  [
    '[MEC-41] an update through pipe',
    [SENT, ...inOp('await use(sent.pipe(Metric.update(1)));')],
    'it is used as a value',
    COUNT,
  ],
  [
    '[MEC-42] an update with no amount',
    [SENT, ...inOp('await use(Metric.update(sent));')],
    'it is used as a value',
    COUNT,
  ],
  [
    '[MEC-43] an optional chain',
    ["const sent = Metric?.counter('sent');"],
    'no plain `const` holds it',
    UP_DOWN,
    'counter',
  ],
  [
    '[MEC-48] a called attribute that a second call replaces',
    [SENT, ...inOp(nested('{ a: f() }', '{ a: g() }'))],
    'an attribute is given twice, and its first value is not a constant',
    COUNT,
  ],
  [
    '[MEC-49] a comma expression as the amount',
    [SENT, ...inOp('await use(Metric.update(sent, (f(), 2)));')],
    'a comma expression is one of its operands',
    COUNT,
  ],
  [
    '[MEC-50] a comma expression as the description',
    ["const sent = Metric.counter('sent', { incremental: true, description: (a, b) });"],
    'a comma expression is one of its operands',
    COUNT,
  ],
  [
    '[MEC-51] a comma expression as the name',
    ["const sent = Metric.counter((f(), 'sent'));"],
    'a comma expression is one of its operands',
    UP_DOWN,
  ],
  [
    '[MEC-52] an exported counter that can go down',
    ["export const sent = Metric.counter('sent');"],
    'it is exported',
    UP_DOWN,
  ],
  [
    '[MEC-56] a description that is given twice',
    ["const sent = Metric.counter('sent', { description: f(), description: g() });"],
    'its options are computed',
    UP_DOWN,
  ],
];

const UNKNOWN_KINDS: readonly (readonly [name: string, rows: Rows, reason: string])[] = [
  [
    '[MEC-13] options in a variable',
    ["const sent = Metric.counter('sent', options);"],
    'its options are computed',
  ],
  [
    '[MEC-14] a computed incremental flag',
    ["const sent = Metric.counter('sent', { incremental });"],
    'its options are computed',
  ],
  [
    '[MEC-53] an exported counter with options in a variable',
    ["export const sent = Metric.counter('sent', options);"],
    'it is exported',
  ],
  [
    '[MEC-54] arguments that are spread',
    ['const sent = Metric.counter(...args);'],
    'its arguments are spread',
  ],
];

const STRAYS: readonly (readonly [name: string, rows: Rows, held: string])[] = [
  [
    '[MEC-20] a counter of another file',
    ["import { sent } from './counters.ts';", ...inOp(UPDATE)],
    'sent',
  ],
  [
    '[MEC-55] a gauge of another file',
    ["import { poolSize } from './metrics.ts';", ...inOp('await use(Metric.update(poolSize, 3));')],
    'poolSize',
  ],
];

type Form = readonly [name: string, imported: string, maker: string, update: string];

const FORMS: readonly Form[] = [
  [
    '[MEC-25] a named import from the Metric subpath is followed',
    "import { counter, update } from 'effect/Metric';",
    'counter',
    'update',
  ],
  [
    '[MEC-28] a renamed import is followed',
    "import { Metric as M } from 'effect';",
    'M.counter',
    'M.update',
  ],
  [
    '[MEC-29] a namespace import of the Metric subpath is followed',
    "import * as Metric from 'effect/Metric';",
    'Metric.counter',
    'Metric.update',
  ],
  [
    '[MEC-30] a namespace import of the package is followed',
    "import * as E from 'effect';",
    'E.Metric.counter',
    'E.Metric.update',
  ],
  ['[MEC-31] a quoted member is followed', METRIC, "Metric['counter']", "Metric['update']"],
];

runRuleCases(
  'migrate-logging',
  migrateLoggingRule,
  {
    valid: [
      {
        name: '[MEC-21] [regression] a Metric of another module',
        code: "import { Metric } from './own.ts';\nconst sent = Metric.counter('sent');",
        filename,
      },
      {
        name: '[MEC-22] [regression] a parameter that hides Metric',
        code: source(["export const own = (Metric) => Metric.counter('sent');"]),
        filename,
      },
      {
        name: '[MEC-23] [regression] a gauge and its update are left to migrate-imports',
        code: source([
          "const size = Metric.gauge('size');",
          ...inOp('await use(Metric.update(size, 1));'),
        ]),
        filename,
      },
      {
        name: '[MEC-44] [regression] the words in a comment and in a string',
        code: source([
          "// Metric.counter('sent')",
          `export const text = "Metric.counter('sent')";`,
        ]),
        filename,
      },
    ],
    invalid: [
      ...REWRITES.map(([name, before, after]) => ({
        name,
        code: source(before),
        filename,
        errors: [report('autoCounter')],
        output: source(after),
      })),
      {
        name: '[MEC-58] the report of an up-down counter names its method',
        code: source(["const sent = Metric.counter('sent');"]),
        filename,
        errors: [report('autoCounter', { method: UP_DOWN })],
        output: source([API, `const sent = ${METER}.createUpDownCounter('sent');`]),
      },
      ...REFUSALS.map(([name, rows, reason, method, held = 'sent']) => ({
        name,
        code: source(rows),
        filename,
        errors: [report('manualCounter', { name: held, reason, method })],
        output: null,
      })),
      ...UNKNOWN_KINDS.map(([name, rows, reason]) => ({
        name,
        code: source(rows),
        filename,
        errors: [report('manualCounterKind', { name: 'sent', reason })],
        output: null,
      })),
      ...STRAYS.map(([name, rows, held]) => ({
        name,
        code: source(rows),
        filename,
        errors: [report('manualMetricUpdate', { name: held })],
        output: null,
      })),
      {
        name: '[MEC-24] a counter with an update in a generator waits for that generator',
        code: [
          "import { Effect, Metric } from 'effect';",
          SENT,
          'export const work = Effect.gen(function* () {',
          '  yield* Metric.update(sent, 1);',
          '});',
        ].join('\n'),
        filename,
        errors: [report('pendingInner')],
        output: null,
      },
      ...FORMS.map(([name, imported, maker, update]) => ({
        name,
        code: [
          OP,
          imported,
          `const sent = ${maker}('sent', { incremental: true });`,
          ...inOp(`await use(${update}(sent, 1));`),
        ].join('\n'),
        filename,
        errors: [report('autoCounter', { method: COUNT })],
        output: [OP, imported, API, MADE, ...inOp('sent.add(1);')].join('\n'),
      })),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
