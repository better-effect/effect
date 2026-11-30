/*
# T-1400: the run wrapper of a runtime that reads a cache states the failures of the lookup

Why: `rt.runPromise(Cache.get(c, 'a'))` became `run(op(...)(async ({ use }) => use(provide(c('a'), await use(rt.deps)))), {})` with no `errors` entry, so tsc reported `use: error not declared` as soon as the lookup could fail. The wrapper is written where the read stands, so any name visible at the read is visible in its spec.

Feature: the wrapper of a runtime run over a cache read lists the failures of the lookup

  Background:
    Given a file with `const rt = ManagedRuntime.make(layer)` and the import of `Cache`, `Effect`, `Layer`, `ManagedRuntime` from 'effect'

  # valid
  Scenario: a read of a module cache built by a runner gives the wrapper an errors entry
    Given `export const c = Effect.runSync(Cache.make(...))` and `export const out = rt.runPromise(Cache.get(c, 'a'))`
    When migrate-services runs with --fix
    Then the wrapper is `op<{ errors: ErrorOf<ReturnType<typeof c>> }>('sample_L<line>')(...)` around `provide(Cache.get(c, 'a'), await use(rt.deps))`

  # valid
  Scenario: a call of a memo gives the wrapper the same entry
    Given `const c = memo(...)` (the form migrate-cache has written when this rule runs again) and `await rt.runPromise(c('a'))` in an async function
    When migrate-services runs with --fix
    Then the wrapper has `errors: ErrorOf<ReturnType<typeof c>>`, and `unwrap(await run(...))` is written as before

  # invalid
  Scenario: any other operand keeps a wrapper without a spec
    Given `rt.runPromise(handler(ids))`, `rt.runPromise(Cache.get(store, 'a'))` for a parameter `store`,
      `rt.runPromise(c('a'))` for a `c` that is not a memo, and `rt.runPromise(Cache.get(c, 'a'))` where the file declares `c` twice
    When migrate-services runs with --fix
    Then the wrapper is written as before, with no spec

  # exceptional
  Scenario: a one-argument Cache.get is not a read of a cache
    Given `rt.runPromise(Cache.get(c))`
    When migrate-services runs with --fix
    Then the wrapper is written as before, with no spec

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORTS = "import { Cache, Effect, Layer, ManagedRuntime } from 'effect';";
const MAKE = 'Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 })';
const MEMO = 'memo((k: string) => fetchItem(k), { key: (k) => k, capacity: 10 })';
const WIRED = 'const rt = wire(layer, { retryFailedBuild: false });';

/** A module over the runtime `rt` with the given rows. */
const moduleOf = (...rows: string[]): string =>
  lines(IMPORTS, 'const rt = ManagedRuntime.make(layer);', ...rows);

/** The same module after the rewrite of the runtime and of the run wrapper rows. */
const wiredOf = (...rows: string[]): string => lines(IMPORTS, WIRED, ...rows);

const wrapper = (memo: string, line: number, spec = ''): string =>
  `run(op${spec}('sample_L${String(line)}')(async ({ use }) => use(provide(${memo}, await use(rt.deps)))), {})`;
const errorsOf = (name: string): string => `<{ errors: ErrorOf<ReturnType<typeof ${name}>> }>`;

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] a read of a cache built by Effect.runSync gives the wrapper an errors entry',
    filename: 'src/sample.ts',
    code: moduleOf(
      `export const c = Effect.runSync(${MAKE});`,
      "export const out = rt.runPromise(Cache.get(c, 'a'));",
    ),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(
      `export const c = Effect.runSync(${MAKE});`,
      `export const out = ${wrapper("Cache.get(c, 'a')", 4, errorsOf('c'))}.then(unwrap);`,
    ),
  },
  {
    name: '[migrate-services] a read of a cache built by the piped runner gives the wrapper an errors entry',
    filename: 'src/sample.ts',
    code: moduleOf(
      `export const c = ${MAKE}.pipe(Effect.runSync);`,
      "export const out = rt.runPromise(Cache.get(c, 'a'));",
    ),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(
      `export const c = ${MAKE}.pipe(Effect.runSync);`,
      `export const out = ${wrapper("Cache.get(c, 'a')", 4, errorsOf('c'))}.then(unwrap);`,
    ),
  },
  {
    name: '[migrate-services] a call of a memo gives the wrapper an errors entry',
    filename: 'src/sample.ts',
    code: moduleOf(
      'export const main = async () => {',
      `  const c = ${MEMO};`,
      "  return await rt.runPromise(c('a'));",
      '};',
    ),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(
      'export const main = async () => {',
      `  const c = ${MEMO};`,
      `  return unwrap(await ${wrapper("c('a')", 5, errorsOf('c'))});`,
      '};',
    ),
  },
  {
    name: '[migrate-services] a read of a cache parameter keeps a wrapper without a spec',
    filename: 'src/sample.ts',
    code: moduleOf("export const out = (store: unknown) => rt.runPromise(Cache.get(store, 'a'));"),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(
      `export const out = (store: unknown) => ${wrapper("Cache.get(store, 'a')", 3)}.then(unwrap);`,
    ),
  },
  {
    name: '[migrate-services] a call of a function that is not a memo keeps a wrapper without a spec',
    filename: 'src/sample.ts',
    code: moduleOf('export const c = makeReader();', "export const out = rt.runPromise(c('a'));"),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(
      'export const c = makeReader();',
      `export const out = ${wrapper("c('a')", 4)}.then(unwrap);`,
    ),
  },
  {
    name: '[migrate-services] a cache name the file declares twice keeps a wrapper without a spec',
    filename: 'src/sample.ts',
    code: moduleOf(
      `export const c = Effect.runSync(${MAKE});`,
      'export const other = () => { const c = 1; return c; };',
      "export const out = rt.runPromise(Cache.get(c, 'a'));",
    ),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(
      `export const c = Effect.runSync(${MAKE});`,
      'export const other = () => { const c = 1; return c; };',
      `export const out = ${wrapper("Cache.get(c, 'a')", 5)}.then(unwrap);`,
    ),
  },
  {
    name: '[migrate-services] any other operand keeps a wrapper without a spec',
    filename: 'src/sample.ts',
    code: moduleOf('export const out = rt.runPromise(handler(ids));'),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(`export const out = ${wrapper('handler(ids)', 3)}.then(unwrap);`),
  },
  {
    name: '[migrate-services] a one-argument Cache.get is not a read of a cache',
    filename: 'src/sample.ts',
    code: moduleOf(
      `export const c = Effect.runSync(${MAKE});`,
      'export const out = rt.runPromise(Cache.get(c));',
    ),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(
      `export const c = Effect.runSync(${MAKE});`,
      `export const out = ${wrapper('Cache.get(c)', 4)}.then(unwrap);`,
    ),
  },
];

runRuleCases(
  'migrate-services states the failures of a cache read in the run wrapper (T-1400)',
  migrateServicesRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
