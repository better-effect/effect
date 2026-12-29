import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] mergeAll and provideMerge become spreads of factory maps',
    code: withHeader(
      lines(
        'const all = Layer.provideMerge(Layer.mergeAll(a, b), c);',
        'const pair = Layer.merge(d, e);',
      ),
    ),
    errors: [report('autoLayerMerge'), report('autoLayerMerge')],
    output: withHeader(lines('const all = { ...a, ...b, ...c };', 'const pair = { ...d, ...e };')),
  },
  {
    name: '[migrate-services] ManagedRuntime over mergeAll of one call becomes wire over a spread',
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)));',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      "export const makeRuntime = () => wire({ ...makeStoreLayer(fetchItem) }, { onBuildFailure: 'keep' });",
    ),
  },
  {
    name: '[migrate-services] ManagedRuntime over an already merged map becomes wire',
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make({ ...makeStoreLayer(fetchItem) });',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      "export const makeRuntime = () => wire({ ...makeStoreLayer(fetchItem) }, { onBuildFailure: 'keep' });",
    ),
  },
  {
    name: '[migrate-services] a runtime handed out by a factory function of the file is still a managed runtime for its consumers',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const makeRuntime = () => ManagedRuntime.make(layer);',
        'export async function check(ids: string[]) {',
        '  const rt = makeRuntime();',
        '  const out = await rt.runPromise(handler(ids));',
        '  await rt.dispose();',
        '  return out;',
        '}',
      ),
    ),
    errors: [reportAt('autoManagedRuntime', 2, 27)],
    output: withHeader(
      lines(
        "const makeRuntime = () => wire(layer, { onBuildFailure: 'keep' });",
        'export async function check(ids: string[]) {',
        '  const rt = makeRuntime();',
        "  const out = unwrap(await run(((effect) => op('sample_L5')(async ({ use }) => use(provide(effect, await use(rt)))))(handler(ids)), {}));",
        '  await rt[Symbol.asyncDispose]();',
        '  return out;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a layer function whose result is provided as deps in the same file returns the plain service value',
    code: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {',
        '  return Layer.succeed(Store)({ load: (id) => f(id) });',
        '}',
        'export const check = Effect.provide(program, makeStoreLayer(f));',
      ),
    ),
    errors: [reportAt('autoLayerType', 2, 43), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): { store: Store } {',
        '  return { store: { load: (id) => f(id) } };',
        '}',
        'export const check = Effect.provide(program, makeStoreLayer(f));',
      ),
    ),
  },
  {
    name: '[migrate-services] a layer constant provided as deps in the same file holds the plain service value',
    code: withHeader(
      lines(
        'const okStore = Layer.succeed(Store)({ load: (id) => f(id) });',
        'export const check = Effect.provide(program, okStore);',
      ),
    ),
    errors: [reportAt('autoLayerEntry', 2, 17)],
    output: withHeader(
      lines(
        'const okStore = { store: { load: (id) => f(id) } };',
        'export const check = Effect.provide(program, okStore);',
      ),
    ),
  },
  {
    name: '[migrate-services] a runtime handle from an imported factory function is consumed through the wire handle',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        "import { makeRuntime } from './app.ts';",
        'export async function check(ids: string[]) {',
        '  const rt = makeRuntime(items);',
        '  const out = await rt.runPromise(handler(ids));',
        '  await rt.dispose();',
        '  return out;',
        '}',
      ),
    ),
    errors: [reportAt('autoManagedRuntime', 5, 21)],
    output: withHeader(
      lines(
        "import { makeRuntime } from './app.ts';",
        'export async function check(ids: string[]) {',
        '  const rt = makeRuntime(items);',
        "  const out = unwrap(await run(((effect) => op('sample_L5')(async ({ use }) => use(provide(effect, await use(rt)))))(handler(ids)), {}));",
        '  await rt[Symbol.asyncDispose]();',
        '  return out;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a listed layer function returns the plain service value though the file never provides it',
    options: [{ providedDepsExports: ['makeStoreLayer'] }],
    code: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {',
        '  return Layer.succeed(Store)({ load: (id) => f(id) });',
        '}',
      ),
    ),
    errors: [reportAt('autoLayerType', 2, 43), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): { store: Store } {',
        '  return { store: { load: (id) => f(id) } };',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a listed layer constant holds the plain service value',
    options: [{ providedDepsExports: ['storeLayer'] }],
    code: withHeader('export const storeLayer = Layer.succeed(Store)({ load: (id) => f(id) });'),
    errors: [reportAt('autoLayerEntry', 2, 27)],
    output: withHeader('export const storeLayer = { store: { load: (id) => f(id) } };'),
  },
  ...[
    { label: 'an empty list', options: [{ providedDepsExports: [] }] },
    { label: 'an unrelated list', options: [{ providedDepsExports: ['otherLayer'] }] },
  ].map(({ label, options }): InvalidCase => ({
    name: `[migrate-services] ${label} leaves the layer function a factory thunk`,
    options,
    code: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): Layer.Layer<Store> {',
        '  return Layer.succeed(Store)({ load: (id) => f(id) });',
        '}',
      ),
    ),
    errors: [reportAt('autoLayerType', 2, 43), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function makeStoreLayer(f: Fetch): { store: () => Store } {',
        '  return { store: (): Store => ({ load: (id) => f(id) }) };',
        '}',
      ),
    ),
  })),
  {
    name: '[migrate-services] a listed layer built by an op keeps the factory thunk',
    options: [{ providedDepsExports: ['storeLayer'] }],
    code: withHeader('export const storeLayer = Layer.effect(Store)(make);'),
    errors: [reportAt('autoLayerEntry', 2, 27)],
    output: withHeader('export const storeLayer = { store: () => make };'),
  },
  {
    name: '[migrate-services] [T-1270] a listed plain deps call merged into a runtime becomes a factory entry',
    options: [{ plainDepsImports: ['makeStoreLayer:Store'] }],
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)));',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      "export const makeRuntime = () => wire({ store: () => makeStoreLayer(fetchItem).store }, { onBuildFailure: 'keep' });",
    ),
  },
  {
    name: '[migrate-services] [T-1270] a listed plain deps call that is the runtime layer itself becomes a factory map',
    options: [{ plainDepsImports: ['makeStoreLayer:Store'] }],
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make(makeStoreLayer(fetchItem));',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      "export const makeRuntime = () => wire({ store: () => makeStoreLayer(fetchItem).store }, { onBuildFailure: 'keep' });",
    ),
  },
  {
    name: '[migrate-services] [T-1270] a listed constant in a plain merge becomes an entry next to the spread of a normal layer',
    options: [{ plainDepsImports: ['storeDeps:SQSClient'] }],
    code: withHeader('export const all = Layer.mergeAll(storeDeps, logLayer);'),
    errors: [reportAt('autoLayerMerge', 2, 20)],
    output: withHeader('export const all = { sqsClient: () => storeDeps.sqsClient, ...logLayer };'),
  },
  ...[
    { label: 'an unlisted name', options: [{ plainDepsImports: ['otherLayer:Other'] }] },
    { label: 'an empty list', options: [{ plainDepsImports: [] }] },
    { label: 'an entry without a service', options: [{ plainDepsImports: ['makeStoreLayer'] }] },
  ].map(({ label, options }): InvalidCase => ({
    name: `[migrate-services] [T-1270] ${label} keeps the spread of the merged call`,
    options,
    code: withHeader(
      'export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(fetchItem)));',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 34)],
    output: withHeader(
      "export const makeRuntime = () => wire({ ...makeStoreLayer(fetchItem) }, { onBuildFailure: 'keep' });",
    ),
  })),
  {
    name: '[migrate-services] an awaited runPromise statement is unwrapped in place and no hand-written kind check is left',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export async function warm(ids: string[]) {',
        '  await rt.runPromise(handler(ids));',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        "const rt = wire(layer, { onBuildFailure: 'keep' });",
        'export async function warm(ids: string[]) {',
        "  unwrap(await run(((effect) => op('sample_L4')(async ({ use }) => use(provide(effect, await use(rt)))))(handler(ids)), {}));",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] a runPromise that is returned without await in an async function keeps the promise and unwraps with then (exceptional)',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export async function start(ids: string[]) {',
        '  return rt.runPromise(handler(ids));',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        "const rt = wire(layer, { onBuildFailure: 'keep' });",
        'export async function start(ids: string[]) {',
        "  return run(((effect) => op('sample_L4')(async ({ use }) => use(provide(effect, await use(rt)))))(handler(ids)), {}).then(unwrap);",
        '}',
      ),
    ),
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-services plain deps option', () => {
  const NAME = 'migrate-services';
  it('[T-1270] accepts a list of plain deps imports, an empty list and both options together', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ plainDepsImports: ['makeStoreLayer:Store'] }]),
    ).toBe(true);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ plainDepsImports: [] }])).toBe(true);
    expect(
      acceptsOptions(NAME, migrateServicesRule, [
        { providedDepsExports: ['makeStoreLayer'], plainDepsImports: ['mk:Store'] },
      ]),
    ).toBe(true);
  });
  it('[T-1270] rejects a string and a non-string entry', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ plainDepsImports: 'makeStoreLayer:Store' }]),
    ).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ plainDepsImports: [1] }])).toBe(false);
  });
});
