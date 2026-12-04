import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

// The scenarios omit imports; this header is prepended to code and output (reports then sit one line lower).
const HEADER = "import { Context, Layer } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-services] [T-1331] an already typed factory map is not reported again',
    code: withHeader(
      'export const live = { store: (): Store => ({ load: (id) => fetchItem(id) }) };',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] [T-1331] Layer.succeed over an object literal types the factory',
    code: withHeader('export const live = Layer.succeed(Store, { load: (id) => fetchItem(id) });'),
    errors: [reportAt('autoLayerEntry', 2, 21)],
    output: withHeader(
      'export const live = { store: (): Store => ({ load: (id) => fetchItem(id) }) };',
    ),
  },
  {
    name: '[migrate-services] [T-1331] Layer.sync over a block thunk types the thunk',
    code: withHeader(
      lines(
        'export const live = Layer.sync(Table, () => {',
        '  const client = open();',
        '  return { query: (input) => client.run(input) };',
        '});',
      ),
    ),
    errors: [reportAt('autoLayerEntry', 2, 21)],
    output: withHeader(
      lines(
        'export const live = { table: (): Table => {',
        '  const client = open();',
        '  return { query: (input) => client.run(input) };',
        '} };',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1331] Layer.sync over a thunk with an object body is typed',
    code: withHeader(
      'export const live = Layer.sync(Table, () => ({ query: (input) => run(input) }));',
    ),
    errors: [reportAt('autoLayerEntry', 2, 21)],
    output: withHeader(
      'export const live = { table: (): Table => ({ query: (input) => run(input) }) };',
    ),
  },
  {
    name: '[migrate-services] [T-1331] Layer.sync over a function expression is typed',
    code: withHeader(
      'export const live = Layer.sync(Table, function () { return { query: (input) => run(input) }; });',
    ),
    errors: [reportAt('autoLayerEntry', 2, 21)],
    output: withHeader(
      'export const live = { table: function (): Table { return { query: (input) => run(input) }; } };',
    ),
  },
  {
    name: '[migrate-services] [T-1331] every entry of a merge is typed',
    code: withHeader(
      'export const live = Layer.mergeAll(Layer.succeed(Store, { load: (id) => f(id) }), Layer.succeed(Log, { emit: (line) => write(line) }));',
    ),
    errors: [reportAt('autoLayerMerge', 2, 21)],
    output: withHeader(
      'export const live = { store: (): Store => ({ load: (id) => f(id) }), log: (): Log => ({ emit: (line) => write(line) }) };',
    ),
  },
  {
    name: '[migrate-services] [T-1331] a static layer of a service class is typed with the class name',
    code: withHeader(
      lines(
        "class Delivery extends Context.Service<Delivery, { readonly send: (r: Req) => Out }>()('k') {",
        '  static readonly fake = Layer.succeed(this, { send: (r) => ok(r) });',
        '}',
      ),
    ),
    errors: [reportAt('autoServiceFactory', 2, 7)],
    output: withHeader(
      lines(
        'interface Delivery { readonly send: (r: Req) => Out }',
        'export const deliveryFake = {',
        '  delivery: (): Delivery => ({ send: (r) => ok(r) }),',
        '};',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1331] values that have a type of their own are not annotated',
    code: withHeader(
      lines(
        'export const a = Layer.succeed(Store, impl);',
        'export const b = Layer.succeed(Store, makeStore());',
        'export const c = Layer.sync(Table, makeTable);',
        'export const d = Layer.sync(Table, () => makeTable());',
        'export const e = Layer.effect(Store, build());',
      ),
    ),
    errors: [
      reportAt('autoLayerEntry', 2, 18),
      reportAt('autoLayerEntry', 3, 18),
      reportAt('autoLayerEntry', 4, 18),
      reportAt('autoLayerEntry', 5, 18),
      reportAt('autoLayerEntry', 6, 18),
    ],
    output: withHeader(
      lines(
        'export const a = { store: () => impl };',
        'export const b = { store: () => makeStore() };',
        'export const c = { table: makeTable };',
        'export const d = { table: () => makeTable() };',
        'export const e = { store: () => build() };',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1331] a thunk that already has a return type keeps it, once',
    code: withHeader(
      'export const live = Layer.sync(Table, (): Table => ({ query: (input) => run(input) }));',
    ),
    errors: [reportAt('autoLayerEntry', 2, 21)],
    output: withHeader(
      'export const live = { table: (): Table => ({ query: (input) => run(input) }) };',
    ),
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
