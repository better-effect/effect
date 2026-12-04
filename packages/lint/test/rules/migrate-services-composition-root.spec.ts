import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

// The scenarios omit imports; this header is prepended to code and output.
const HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const MAP = 'Record<string, (deps: never) => unknown>';

const valid: ValidCase[] = [
  {
    name: '[migrate-services] [T-1312] a pipe of a value that is not a layer and a function over a map are not reported',
    code: withHeader(
      lines(
        'export const y = x.pipe(map(f));',
        `export const z = (adapters: ${MAP}) => ({ ...adapters });`,
      ),
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] [T-1312] the router composition function',
    code: withHeader(
      lines(
        'export function routerLayer<E>(adapters: Layer.Layer<Adapters, E>, delivery: Layer.Layer<Delivery, never, Config> = deliveryAlb): Layer.Layer<Services, E> {',
        '  return Layer.mergeAll(discovery, secret, delivery).pipe(Layer.provideMerge(adapters));',
        '}',
      ),
    ),
    errors: [
      report('autoLayerParamType'),
      report('autoLayerParamType'),
      report('autoLayerReturnType'),
      report('autoLayerMerge'),
    ],
    output: withHeader(
      lines(
        `export function routerLayer(adapters: ${MAP}, delivery: ${MAP} = deliveryAlb) {`,
        '  return { ...discovery, ...secret, ...delivery, ...adapters };',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1312] a pipe as the expression body of an arrow becomes a parenthesised map',
    code: withHeader('export const both = () => a.pipe(Layer.provide(b));'),
    errors: [report('autoLayerMerge')],
    output: withHeader('export const both = () => ({ ...a, ...b });'),
  },
  {
    name: '[migrate-services] [T-1312] several layer operators in one pipe are all merged, in order',
    code: withHeader('export const all = a.pipe(Layer.provide(b), Layer.provideMerge(c));'),
    errors: [report('autoLayerMerge')],
    output: withHeader('export const all = { ...a, ...b, ...c };'),
  },
  {
    name: '[migrate-services] [T-1312] the receiver is an entry layer',
    code: withHeader(
      'export const live = Layer.succeed(Store)(impl).pipe(Layer.provideMerge(base));',
    ),
    errors: [report('autoLayerMerge')],
    output: withHeader('export const live = { store: () => impl, ...base };'),
  },
  {
    name: '[migrate-services] [T-1312] a runtime over a layer parameter',
    code: withHeader(
      lines(
        'export async function start<E>(layer: Layer.Layer<Services, E>) {',
        '  const rt = ManagedRuntime.make(layer);',
        '  await rt.dispose();',
        '}',
      ),
    ),
    errors: [report('autoLayerParamType'), report('autoManagedRuntime')],
    output: withHeader(
      lines(
        `export async function start(layer: ${MAP}) {`,
        '  const rt = wire(layer, { retryFailedBuild: false });',
        '  await rt[Symbol.asyncDispose]();',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1312] a runtime over a pipe',
    code: withHeader(
      lines(
        'export async function start() {',
        '  const rt = ManagedRuntime.make(a.pipe(Layer.provideMerge(b)));',
        '  await rt.dispose();',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'export async function start() {',
        '  const rt = wire({ ...a, ...b }, { retryFailedBuild: false });',
        '  await rt[Symbol.asyncDispose]();',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1312] a parameter typed with one bare service keeps its single-service map type',
    code: withHeader('export const use = (store: Layer.Layer<Store>) => store;'),
    errors: [report('autoLayerType')],
    output: withHeader('export const use = (store: { store: () => Store }) => store;'),
  },
  {
    name: '[migrate-services] [T-1312] a pipe with an operator that has no map counterpart is left whole',
    code: withHeader('export const tapped = Layer.mergeAll(a, b).pipe(Layer.tap(log));'),
    errors: [report('fallbackLayer'), report('fallbackLayer')],
    output: null,
  },
  {
    name: '[migrate-services] [T-1312] a layer type outside a parameter or return position is still a fallback',
    code: withHeader('export const held: Layer.Layer<Services, E> = make();'),
    errors: [report('fallbackLayer')],
    output: null,
  },
  {
    name: '[migrate-services] [T-1312] a return annotation of a function that returns something else is a fallback',
    code: withHeader(
      'export const same = (l: Record<string, (deps: never) => unknown>): Layer.Layer<Services, E> => l;',
    ),
    errors: [report('fallbackLayer')],
    output: null,
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
