import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const MAP = 'const flaky = { store: () => impl, ...{ log: () => logger } };';

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1351] a map that spreads an unknown value stays',
    code: lines(
      'const flaky = { store: () => impl, ...base };',
      'export const r = await run(p, flaky);',
    ),
  },
  {
    name: '[migrate-run][T-1351] a spread literal that holds a plain value stays',
    code: lines(
      "const deps = { store: () => impl, ...{ name: 'x' } };",
      'export const r = await run(p, deps);',
    ),
  },
  {
    name: '[migrate-run][T-1351] an already migrated run stays',
    code: lines(
      MAP,
      'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
      "export const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1351] a factory map with a literal spread gets its wiring in front of the run',
    code: lines(MAP, 'export const r = await run(p, flaky);'),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 24)],
    output: lines(
      MAP,
      'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
      "export const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L2')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
    ),
  },
  {
    name: '[migrate-run][T-1351] a run of the same map inside a function wires in the wrapper',
    code: lines(MAP, 'async function go() {', '  return await run(p, flaky);', '}'),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 16)],
    output: lines(
      MAP,
      'async function go() {',
      "  return await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      '}',
    ),
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
