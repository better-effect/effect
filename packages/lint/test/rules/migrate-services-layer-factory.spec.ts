import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

// The scenarios omit imports; this header is prepended to code and output (reports then sit one line lower).
const HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-services] [T-1311] a function that is already a factory map arrow is not reported',
    code: withHeader('export const configLayer = (env: Env) => ({ config: () => build(env) });'),
  },
  {
    name: '[migrate-services] [T-1311] a function returning a plain map under a map type is not reported',
    code: withHeader(
      'export const storeLayer = (f: Fetch): { store: () => Store } => ({ store: () => impl(f) });',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] [T-1311] an arrow returning Layer.effect with an error type in its annotation',
    code: withHeader(
      'export const configLayer = (env: Env): Layer.Layer<Config, BadConfig> => Layer.effect(Config, build(env));',
    ),
    errors: [reportAt('autoLayerReturnType', 2, 40), reportAt('autoLayerEntry', 2, 74)],
    output: withHeader('export const configLayer = (env: Env) => ({ config: () => build(env) });'),
  },
  {
    name: '[migrate-services] [T-1311] a single-service annotation keeps its factory map type and the body is parenthesised',
    code: withHeader(
      'export const storeLayer = (f: Fetch): Layer.Layer<Store> => Layer.succeed(Store)({ load: (id) => f(id) });',
    ),
    errors: [reportAt('autoLayerType', 2, 39), reportAt('autoLayerEntry', 2, 61)],
    output: withHeader(
      'export const storeLayer = (f: Fetch): { store: () => Store } => ({ store: (): Store => ({ load: (id) => f(id) }) });',
    ),
  },
  {
    name: '[migrate-services] [T-1311] a merge as the expression body of an arrow becomes a parenthesised spread map',
    code: withHeader('export const all = () => Layer.mergeAll(a, b);'),
    errors: [reportAt('autoLayerMerge', 2, 26)],
    output: withHeader('export const all = () => ({ ...a, ...b });'),
  },
  {
    name: '[migrate-services] [T-1311] a body that is already parenthesised gets no second pair',
    code: withHeader('export const live = () => (Layer.succeed(Store)(impl));'),
    errors: [reportAt('autoLayerEntry', 2, 28)],
    output: withHeader('export const live = () => ({ store: () => impl });'),
  },
  {
    name: '[migrate-services] [T-1311] a function with a block body that returns the layer drops its annotation',
    code: withHeader(
      lines(
        'export function configLayer(env: Env): Layer.Layer<Config, BadConfig> {',
        '  return Layer.effect(Config, build(env));',
        '}',
      ),
    ),
    errors: [reportAt('autoLayerReturnType', 2, 40), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function configLayer(env: Env) {',
        '  return { config: () => build(env) };',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1311] an annotation with a requirement argument is dropped as well',
    code: withHeader(
      'export const configLayer = (env: Env): Layer.Layer<Config, BadConfig, Base> => Layer.effect(Config, build(env));',
    ),
    errors: [reportAt('autoLayerReturnType', 2, 40), reportAt('autoLayerEntry', 2, 80)],
    output: withHeader('export const configLayer = (env: Env) => ({ config: () => build(env) });'),
  },
  {
    name: '[migrate-services] [T-1311] an annotation whose function does not return a rewritable layer call stays a fallback',
    code: withHeader(
      'export const scoped = (env: Env): Layer.Layer<Config, BadConfig> => Layer.scoped(Config, acquire(env));',
    ),
    errors: [report('fallbackLayer'), report('fallbackLayer')],
    output: null,
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
