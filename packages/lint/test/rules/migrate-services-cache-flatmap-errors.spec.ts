import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORTS = "import { Cache, Effect, Layer, ManagedRuntime } from 'effect';";
const WIRED = "const rt = wire(layer, { onBuildFailure: 'keep' });";
const MAKE = 'Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 })';
const READ = "(cache) => Cache.get(cache, 'a')";
const flatMap = (construction: string, callback = READ): string =>
  `Effect.flatMap(${construction}, ${callback})`;

const moduleOf = (...rows: string[]): string =>
  lines(IMPORTS, 'const rt = ManagedRuntime.make(layer);', ...rows);
const wiredOf = (...rows: string[]): string => lines(IMPORTS, WIRED, ...rows);

const wrapper = (operand: string, line: number, spec = ''): string =>
  `run(((effect) => op${spec}('sample_L${String(line)}')(async ({ use }) => use(provide(effect, await use(rt)))))(${operand}), {})`;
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
