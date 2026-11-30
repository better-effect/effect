/*
Feature: the codemod applies Effect.map / Effect.flatMap over a cache construction to the memo and the output type-checks

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And "type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0

  # valid
  Scenario: Effect.map over Cache.make yielded in Effect.gen becomes a module-level memo and type-checks
    Given one generator with `yield* Effect.map(Cache.make(...), f)` and one with `yield* Cache.make(...).pipe(Effect.map(f))`,
      each reading the mapped function with `yield*`
    When the codemod runs
    Then each mapped value is declared at module level as `const <name> = ((cache) => ...)(memo(`
    And the output has no `map(memo(`, no `use(memo(` and no import from 'effect'
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: runners over Effect.map and Effect.flatMap become the function applied to the memo and type-check
    Given `Effect.runSync(Effect.map(Cache.make(...), f))`, `Cache.make(...).pipe(Effect.map(f), Effect.runSync)`,
      an awaited `Effect.runPromise(Effect.map(Cache.makeWith(...), f))` and `Effect.runPromise(Effect.flatMap(Cache.make(...), f))`
    When the codemod runs
    Then the output applies each function to `memo(` and has no `map(memo(`, no `run(memo(` and no import from 'effect'
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: pipe(Cache.make(...), Effect.runSync) leaves no pipe import
    Given `export const cache = pipe(Cache.make(...), Effect.runSync)` read by `Effect.runPromise(Cache.get(cache, 'a'))`
    When the codemod runs
    Then the output has `export const cache = memo(`, no `pipe` and no import from 'effect'
    And the output type-checks
    And a second run changes nothing

  # invalid
  Scenario: andThen, tap and a kept Effect.map are left for the user
    Given `yield* Effect.andThen(Cache.make(...), f)`, `yield* Effect.tap(Cache.make(...), f)` and
      `export const made = Effect.map(Cache.make(...), f)`
    When the codemod runs
    Then each construction is left as written and no `memo(` is written
    And the residual lists a `migrate-cache` `fallbackCacheShape` site for each
    And a second run changes nothing

  # exceptional
  Scenario: an Effect.map handed to Layer.effect is left for the user and the run does not throw
    Given `Layer.effect(Store, Effect.map(Cache.make(...), f))`
    When the codemod runs
    Then the construction is left as written, the residual lists a `migrate-cache` `fallbackCacheShape` site,
      and the run reports no write errors

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const HEADER = [
  "import { Cache, Effect } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
];

const MAKE = 'Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10 })';

const GENERATORS = [
  ...HEADER,
  'export const first = Effect.gen(function* () {',
  `  const getA = yield* Effect.map(${MAKE}, (cache) => (key: string) => Cache.get(cache, key));`,
  "  return yield* getA('a');",
  '});',
  'export const second = Effect.gen(function* () {',
  `  const getB = yield* ${MAKE}.pipe(Effect.map((cache) => (key: string) => Cache.get(cache, key)));`,
  "  return yield* getB('b');",
  '});',
  '',
].join('\n');

const RUNNERS = [
  ...HEADER,
  `export const svc = Effect.runSync(Effect.map(${MAKE}, (cache) => ({ get: (key: string) => Cache.get(cache, key) })));`,
  `export const piped = ${MAKE}.pipe(Effect.map((cache) => ({ get: (key: string) => Cache.get(cache, key) })), Effect.runSync);`,
  'export const handler = async (key: string) => {',
  '  const get = await Effect.runPromise(',
  '    Effect.map(Cache.makeWith((id: string) => fetchItem(id), { capacity: 4 }), (cache) => (id: string) => Cache.get(cache, id)),',
  '  );',
  '  return Effect.runPromise(get(key));',
  '};',
  `export const value = Effect.runPromise(Effect.flatMap(${MAKE}, (cache) => Cache.get(cache, 'a')));`,
  '',
].join('\n');

const PIPED_RUNNER = [
  "import { Cache, Effect, pipe } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  `export const cache = pipe(${MAKE}, Effect.runSync);`,
  "export const first = Effect.runPromise(Cache.get(cache, 'a'));",
  '',
].join('\n');

const NOT_MAPPED = [
  ...HEADER,
  'declare const note: (cache: unknown) => Effect.Effect<void>;',
  'export const chained = Effect.gen(function* () {',
  `  return yield* Effect.andThen(${MAKE}, (cache) => Cache.get(cache, 'a'));`,
  '});',
  'export const tapped = Effect.gen(function* () {',
  `  return yield* Effect.tap(${MAKE}, note);`,
  '});',
  `export const made = Effect.map(${MAKE}, (cache) => cache);`,
  '',
].join('\n');

const IN_LAYER = [
  "import { Cache, Context, Effect, Layer } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  "export class Store extends Context.Tag('Store')<Store, { readonly get: (key: string) => Effect.Effect<number, Error> }>() {}",
  `export const live = Layer.effect(Store, Effect.map(${MAKE}, (cache) => ({ get: (key: string) => Cache.get(cache, key) })));`,
  '',
].join('\n');

interface Migrated {
  readonly dir: string;
  readonly text: string;
  readonly result: CodemodResult;
}

async function codemod(dir: string, file: string): Promise<CodemodResult> {
  return runCodemod({ cwd: dir, files: [file], plugin: await loadRealPlugin() }, realPorts);
}

async function migrate(file: string, source: string): Promise<Migrated> {
  const dir = await makeProject({ [file]: source, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const result = await codemod(dir, file);
  expect(result.errors).toEqual([]);
  return { dir, text: await readFileText(dir, file), result };
}

async function typecheck(dir: string): Promise<{ code: number; output: string }> {
  const ran = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { code: ran.code, output: ran.stdout + ran.stderr };
}

/** The output type-checks and a second run over it changes nothing. */
async function expectCleanAndStable(dir: string, file: string, text: string): Promise<void> {
  const checked = await typecheck(dir);
  expect(checked.output).toBe('');
  expect(checked.code).toBe(0);
  await expectStable(dir, file, text);
}

/** A second run over the migrated file changes nothing. */
async function expectStable(dir: string, file: string, text: string): Promise<void> {
  const again = await codemod(dir, file);
  expect(again.changedFiles).toEqual([]);
  expect(await readFileText(dir, file)).toBe(text);
}

/** The `migrate-cache` `fallbackCacheShape` sites the run left for the user. */
function cacheShapeSites(result: CodemodResult): number {
  return result.residual.filter(
    (site) => site.rule === 'migrate-cache' && site.messageId === 'fallbackCacheShape',
  ).length;
}

describe('codemod over Effect.map / Effect.flatMap around a cache construction (T-1399)', () => {
  it('[T-1399] Effect.map over Cache.make yielded in Effect.gen becomes a module-level memo and type-checks', async () => {
    const { dir, text } = await migrate('src/gen.ts', GENERATORS);
    expect(text).toContain('\nconst getA = ((cache) => (key: string) => cache(key))(memo(');
    expect(text).toContain('\nconst getB = ((cache) => (key: string) => cache(key))(memo(');
    expect(text).not.toContain('map(memo(');
    expect(text).not.toContain('use(memo(');
    expect(text).not.toContain("from 'effect'");
    await expectCleanAndStable(dir, 'src/gen.ts', text);
  }, 120_000);

  it('[T-1399] runners over Effect.map and Effect.flatMap become the function applied to the memo and type-check', async () => {
    const { dir, text } = await migrate('src/runners.ts', RUNNERS);
    expect(text).toContain(
      'export const svc = ((cache) => ({ get: (key: string) => cache(key) }))(memo(',
    );
    expect(text).toContain(
      'export const piped = ((cache) => ({ get: (key: string) => cache(key) }))(memo(',
    );
    expect(text).toContain('const get = ((cache) => (id: string) => cache(id))(memo(');
    expect(text).toContain("export const value = run(((cache) => cache('a'))(memo(");
    expect(text).not.toContain('map(memo(');
    expect(text).not.toContain('run(memo(');
    expect(text).not.toContain("from 'effect'");
    await expectCleanAndStable(dir, 'src/runners.ts', text);
  }, 120_000);

  it('[T-1399] pipe(Cache.make(...), Effect.runSync) leaves no pipe import', async () => {
    const { dir, text } = await migrate('src/piped.ts', PIPED_RUNNER);
    expect(text).toContain('export const cache = memo(');
    expect(text).not.toContain('pipe');
    expect(text).not.toContain("from 'effect'");
    await expectCleanAndStable(dir, 'src/piped.ts', text);
  }, 120_000);

  it('[T-1399] andThen, tap and a kept Effect.map are left for the user', async () => {
    const { dir, text, result } = await migrate('src/kept.ts', NOT_MAPPED);
    expect(text).toContain(`Effect.andThen(${MAKE}, `);
    expect(text).toContain(`Effect.tap(${MAKE}, note)`);
    expect(text).toContain(`export const made = Effect.map(${MAKE}, (cache) => cache);`);
    expect(text).not.toContain('memo(');
    expect(cacheShapeSites(result)).toBe(3);
    await expectStable(dir, 'src/kept.ts', text);
  }, 120_000);

  it('[T-1399] an Effect.map handed to Layer.effect is left for the user and the run does not throw', async () => {
    const { text, result } = await migrate('src/layer.ts', IN_LAYER);
    expect(text).toContain(`Effect.map(${MAKE}, `);
    expect(text).not.toContain('memo(');
    expect(cacheShapeSites(result)).toBe(1);
  }, 120_000);
});
