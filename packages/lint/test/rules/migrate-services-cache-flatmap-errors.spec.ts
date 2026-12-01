/*
# T-1414: the run wrapper of `rt.runPromise(Effect.flatMap(Cache.make(...), f))` states the lookup failures

Why: the wrapper migrate-services writes around a runtime run of a flatMap over a cache construction carried no spec, so once migrate-cache turns the construction into a memo, tsc reports `use: error not declared` as soon as the lookup can fail. The construction cannot fail, so the run fails with what the lookup fails with, which the same readers as the generator case (T-1400) can name from the lookup.

Feature: the wrapper of a runtime run over a flatMap of a cache construction lists the lookup failures

  Background:
    Given a file with `const rt = ManagedRuntime.make(layer)` and the import of `Cache`, `Effect`, `Layer`, `ManagedRuntime` from 'effect'

  # valid
  Scenario: a flatMap over a construction that reads the cache gives the wrapper an errors entry
    Given `rt.runPromise(Effect.flatMap(Cache.make({ lookup: (k) => fetchItem(k), capacity: 10 }), (cache) => Cache.get(cache, 'a')))`
    And the same awaited in an async function, and with `Cache.makeWith(fetchItem, { capacity: 10 })`
    When migrate-services runs with --fix
    Then the wrapper is `op<{ errors: ErrorOf<ReturnType<typeof fetchItem>> }>('sample_L<line>')(...)` around `provide(<the flatMap>, await use(rt.deps))`

  # invalid
  Scenario: a flatMap whose lookup or callback cannot be read keeps a wrapper without a spec
    Given a lookup with a block body, a lookup that reads a parameter of its own, a callback that does more than `Cache.get(cache, key)`
    When migrate-services runs with --fix
    Then the wrapper is written as before, with no spec

  # exceptional
  Scenario: a flatMap over an ordinary op is not a cache read
    Given `rt.runPromise(Effect.flatMap(load(1), (x) => g(x)))`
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
const WIRED = 'const rt = wire(layer, { retryFailedBuild: false });';
const MAKE = 'Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 })';
const READ = "(cache) => Cache.get(cache, 'a')";
const flatMap = (construction: string, callback = READ): string =>
  `Effect.flatMap(${construction}, ${callback})`;

const moduleOf = (...rows: string[]): string =>
  lines(IMPORTS, 'const rt = ManagedRuntime.make(layer);', ...rows);
const wiredOf = (...rows: string[]): string => lines(IMPORTS, WIRED, ...rows);

const wrapper = (operand: string, line: number, spec = ''): string =>
  `run(op${spec}('sample_L${String(line)}')(async ({ use }) => use(provide(${operand}, await use(rt.deps)))), {})`;
const errorsOf = (query: string): string => `<{ errors: ErrorOf<${query}> }>`;
const LOOKUP = errorsOf('ReturnType<typeof fetchItem>');

function wrapped(name: string, operand: string, spec: string, awaited = false): InvalidCase {
  const before = awaited
    ? ['export const main = async () => {', `  return await rt.runPromise(${operand});`, '};']
    : [`export const out = rt.runPromise(${operand});`];
  const line = awaited ? 4 : 3;
  const after = awaited
    ? [
        'export const main = async () => {',
        `  return unwrap(await ${wrapper(operand, line, spec)});`,
        '};',
      ]
    : [`export const out = ${wrapper(operand, line, spec)}.then(unwrap);`];
  return {
    name: `[migrate-services] ${name}`,
    filename: 'src/sample.ts',
    code: moduleOf(...before),
    errors: [report('autoManagedRuntime')],
    output: wiredOf(...after),
  };
}

const invalid: InvalidCase[] = [
  wrapped('a flatMap over Cache.make gives the wrapper the lookup failures', flatMap(MAKE), LOOKUP),
  wrapped(
    'an awaited flatMap over Cache.make gives the wrapper the lookup failures',
    flatMap(MAKE),
    LOOKUP,
    true,
  ),
  wrapped(
    'a flatMap over Cache.makeWith with a path lookup gives the wrapper that function',
    flatMap('Cache.makeWith(fetchItem, { capacity: 10 })'),
    LOOKUP,
  ),
  wrapped(
    'a flatMap over a lookup calling a member of a module name gives the wrapper that member',
    flatMap('Cache.make({ lookup: (k: string) => svc.load(k), capacity: 10 })'),
    errorsOf('ReturnType<typeof svc.load>'),
  ),
  wrapped(
    'a flatMap with a block body lookup keeps a wrapper without a spec',
    flatMap('Cache.make({ lookup: (k: string) => { return fetchItem(k); }, capacity: 10 })'),
    '',
  ),
  wrapped(
    'a flatMap whose lookup reads a parameter of its own keeps a wrapper without a spec',
    flatMap('Cache.make({ lookup: (k: Loader) => k.load(), capacity: 10 })'),
    '',
  ),
  wrapped(
    'a flatMap whose callback does more than read the cache keeps a wrapper without a spec',
    flatMap(MAKE, "(cache) => Effect.map(Cache.get(cache, 'a'), (n) => n + 1)"),
    '',
  ),
  wrapped(
    'a flatMap over an ordinary op keeps a wrapper without a spec',
    'Effect.flatMap(load(1), (x) => g(x))',
    '',
  ),
];

runRuleCases(
  'migrate-services states the failures of a flatMap over a cache in the run wrapper (T-1414)',
  migrateServicesRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
