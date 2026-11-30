/*
Feature: migrate-run builds a factory map that is handed to provide (T-1361)
  As the migrate-run rule
  I want `provide(op, map)` with a factory map to build the map with wire first
  So that the op reads its services and not the functions that make them

  Scenario: a literal factory map given to provide is built with wire
    Given `export const r = provide(p, { store: () => impl });`
    When the rule runs with --fix
    Then the call becomes `op<{ errors: ErrorOf<typeof p>; deps: Omit<Deps<typeof p>, 'store'> }>('sample_L1')(async ({ use }) => use(provide(p, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps))))`

  Scenario: spreads of a local factory function and of a hinted import are built with wire
    Given the option `{ factoryMapImports: ['secrets'] }`, a local `stripeLayer` whose result is a factory map and `provide(p, { ...stripeLayer(key), ...secrets })`
    When the rule runs with --fix
    Then the whole map is the argument of `wire(..., { retryFailedBuild: false })` inside the wrapper

  Scenario: a hinted import or a constant factory map given to provide is built with wire
    Given the option `{ factoryMapImports: ['secrets'] }` and `provide(p, secrets)`, or a constant `flaky = { store: () => impl }` and `provide(p, flaky)`
    When the rule runs with --fix
    Then the name is the argument of `wire` in the wrapper

  Scenario: a literal factory map given to run as deps is built in the wrapper
    Given `run(p, { store: () => impl })`
    When the rule runs with --fix
    Then the wrapper builds `wire({ store: () => impl }, { retryFailedBuild: false }).deps` in place

  Scenario: plain deps and unknown values are left alone (exceptional)
    Given `provide(p, { name: 'x' })`, `provide(p, base)`, `provide(p, { ...base, store: () => impl })` and `provide(p, secrets)` without the option
    When the rule runs
    Then it reports nothing

  Scenario: an already built map is left alone (idempotent)
    Given `provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps))`
    When the rule runs
    Then it reports nothing

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const HINT = [{ factoryMapImports: ['secrets'] }];
const STRIPE = 'const stripeLayer = (key: string) => ({ stripe: () => ({ key }) });';

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1361] plain deps given to provide stay',
    code: "export const r = provide(p, { name: 'x' });",
  },
  {
    name: '[migrate-run][T-1361] an unknown value given to provide stays',
    code: 'export const r = provide(p, base);',
  },
  {
    name: '[migrate-run][T-1361] a map that spreads an unknown value stays',
    code: 'export const r = provide(p, { ...base, store: () => impl });',
  },
  {
    name: '[migrate-run][T-1361] an imported name without the hint stays',
    code: 'export const r = provide(p, secrets);',
  },
  {
    name: '[migrate-run][T-1361] an already built map stays',
    code: lines(
      'const flaky = { store: () => impl };',
      'export const r = provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps));',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1361] a literal factory map given to provide is built with wire',
    code: 'export const r = provide(p, { store: () => impl });',
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 1, 18)],
    output:
      "export const r = op<{ errors: ErrorOf<typeof p>; deps: Omit<Deps<typeof p>, 'store'> }>('sample_L1')(async ({ use }) => use(provide(p, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps))));",
  },
  {
    name: '[migrate-run][T-1361] spreads of a local factory function and a hinted import are built with wire',
    code: lines(STRIPE, 'export const r = provide(p, { ...stripeLayer(key), ...secrets });'),
    options: HINT,
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 18)],
    output: lines(
      STRIPE,
      "export const r = op<{ errors: ErrorOf<typeof p> | WireErrors<ReturnType<typeof stripeLayer>> | WireErrors<typeof secrets>; deps: Omit<Deps<typeof p>, keyof ReturnType<typeof stripeLayer> | keyof typeof secrets> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire({ ...stripeLayer(key), ...secrets }, { retryFailedBuild: false }).deps))));",
    ),
  },
  {
    name: '[migrate-run][T-1361] a hinted import given to provide is built with wire',
    code: 'export const r = provide(p, secrets);',
    options: HINT,
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 1, 18)],
    output:
      "export const r = op<{ errors: ErrorOf<typeof p> | WireErrors<typeof secrets>; deps: Omit<Deps<typeof p>, keyof typeof secrets> }>('sample_L1')(async ({ use }) => use(provide(p, await use(wire(secrets, { retryFailedBuild: false }).deps))));",
  },
  {
    name: '[migrate-run][T-1361] a constant factory map given to provide is built with wire',
    code: lines('const flaky = { store: () => impl };', 'export const r = provide(p, flaky);'),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 18)],
    output: lines(
      'const flaky = { store: () => impl };',
      "export const r = op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky>; deps: Omit<Deps<typeof p>, keyof typeof flaky> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps))));",
    ),
  },
  {
    name: '[migrate-run][T-1361] a literal factory map given to run as deps is built in the wrapper',
    code: 'export const r = await run(p, { store: () => impl });',
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 1, 24)],
    output:
      "export const r = await run(op<{ errors: ErrorOf<typeof p> }>('sample_L1')(async ({ use }) => use(provide(p, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps)))), {});",
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint'] });
