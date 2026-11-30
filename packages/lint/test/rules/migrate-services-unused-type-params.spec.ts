/*
Feature: migrate-services drops the type parameters a removed layer type leaves unread (T-1391)
  As the migrate-services rule
  I want a function whose `Layer.Layer<R, E>` parameter or return types are removed to lose the type parameters only those types read
  So that the migrated signature passes the project's own `no-unused-vars` (router `routerLayer<E>`, `makeHandler<E>`)

  Background:
    Given a file that imports `Layer` from `effect`

  Scenario: a type parameter read only by the layer parameter type is dropped
    Given `export function makeHandler<E>(layer: Layer.Layer<Services, E>) { return build(layer); }`
    When the rule runs with --fix
    Then the function is `export function makeHandler(layer: Record<string, (deps: never) => unknown>)`

  Scenario: two layer parameters that share the type parameter drop it once
    Given `export function both<E>(a: Layer.Layer<A, E>, b: Layer.Layer<B, E>) { return [a, b]; }`
    When the rule runs with --fix
    Then both parameters are factory maps and the function has no type parameter list

  Scenario: only the unread type parameter of several is dropped
    Given `export function pick<A, E>(layer: Layer.Layer<A, E>, value: A) { return value; }`
    When the rule runs with --fix
    Then the list is `<A>`

  Scenario: a generic arrow function drops its list the same way
    Given `export const start = <E>(layer: Layer.Layer<Services, E>) => build(layer);`
    When the rule runs with --fix
    Then the arrow is `(layer: Record<string, (deps: never) => unknown>) => build(layer)`

  Scenario: a type parameter still read by the return type is kept (exceptional)
    Given `export function keep<E>(layer: Layer.Layer<Services, E>): Outcome<E> { return run(layer); }`
    When the rule runs with --fix
    Then the parameter is a factory map and `<E>` stays

  Scenario: a type parameter read in the body is kept (invalid)
    Given `export function local<E>(layer: Layer.Layer<Services, E>) { const seen: E[] = []; return [layer, seen]; }`
    When the rule runs with --fix
    Then the parameter is a factory map and `<E>` stays

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const HEADER = "import { Layer } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const MAP = 'Record<string, (deps: never) => unknown>';

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services][T-1391] a type parameter read only by the layer parameter type is dropped',
    code: withHeader(
      'export function makeHandler<E>(layer: Layer.Layer<Services, E>) { return build(layer); }',
    ),
    errors: [report('autoLayerParamType')],
    output: withHeader(`export function makeHandler(layer: ${MAP}) { return build(layer); }`),
  },
  {
    name: '[migrate-services][T-1391] two layer parameters that share the type parameter drop it once',
    code: withHeader(
      'export function both<E>(a: Layer.Layer<A, E>, b: Layer.Layer<B, E>) { return [a, b]; }',
    ),
    errors: [report('autoLayerParamType'), report('autoLayerParamType')],
    output: withHeader(`export function both(a: ${MAP}, b: ${MAP}) { return [a, b]; }`),
  },
  {
    name: '[migrate-services][T-1391] only the unread type parameter of several is dropped',
    code: withHeader(
      'export function pick<A, E>(layer: Layer.Layer<A, E>, value: A) { return value; }',
    ),
    errors: [report('autoLayerParamType')],
    output: withHeader(`export function pick<A>(layer: ${MAP}, value: A) { return value; }`),
  },
  {
    name: '[migrate-services][T-1391] a generic arrow function drops its list the same way',
    code: withHeader('export const start = <E>(layer: Layer.Layer<Services, E>) => build(layer);'),
    errors: [report('autoLayerParamType')],
    output: withHeader(`export const start = (layer: ${MAP}) => build(layer);`),
  },
  {
    name: '[migrate-services][T-1391] a type parameter still read by the return type is kept (exceptional)',
    code: withHeader(
      'export function keep<E>(layer: Layer.Layer<Services, E>): Outcome<E> { return run(layer); }',
    ),
    errors: [report('autoLayerParamType')],
    output: withHeader(`export function keep<E>(layer: ${MAP}): Outcome<E> { return run(layer); }`),
  },
  {
    name: '[migrate-services][T-1391] a type parameter read in the body is kept (invalid)',
    code: withHeader(
      'export function local<E>(layer: Layer.Layer<Services, E>) { const seen: E[] = []; return [layer, seen]; }',
    ),
    errors: [report('autoLayerParamType')],
    output: withHeader(
      `export function local<E>(layer: ${MAP}) { const seen: E[] = []; return [layer, seen]; }`,
    ),
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
