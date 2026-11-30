/*
# T-1400: the codemod states the failures of a fallible cache lookup in the op spec and the output type-checks

Why: after the codemod, `await use(c('a'))` in `op('main')`, `await use(((cache) => cache('a'))(memo(...)))` and `use(provide(c('a'), await use(rt.deps)))` stood in ops without an `errors` entry, so a lookup that fails with `Error` gave `use: error not declared`. Each of those three specs avoided the shape with an infallible lookup. "Type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0.

Feature: a fallible cache lookup is declared in the op that reads it

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And `fetchItem` returns an Effect that can fail with `Error`

  # valid
  Scenario: a generator reading a module cache built by a runner declares the lookup failure
    Given `export const c = Effect.runSync(Cache.make(...))` and `export const d = Cache.makeWith(...).pipe(Effect.runSync)`
    And a generator reading both with `yield* Cache.get(...)`
    When the codemod runs
    Then the op is `op<{ errors: ErrorOf<ReturnType<typeof c>> | ErrorOf<ReturnType<typeof d>>; deps: ... }>('main')`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: a flatMap over a construction in a generator declares the lookup failure
    Given generators with `yield* Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, 'a'))`, the same with `Cache.makeWith`, and the piped form `Cache.make(...).pipe(Effect.flatMap(...))`
    When the codemod runs
    Then each op has `errors: ErrorOf<ReturnType<typeof fetchItem>>` and the read is `((cache) => cache('a'))(memo(`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: the run wrapper of a ManagedRuntime read declares the lookup failure
    Given `const rt = ManagedRuntime.make(layer)`, `export const c = rt.runSync(Cache.make(...))` and `export const out = rt.runPromise(Cache.get(c, 'a'))`
    And an async function with `const local = await rt.runPromise(Cache.make(...))` and `await rt.runPromise(Cache.get(local, 'a'))`
    When the codemod runs
    Then each wrapper is `op<{ errors: ErrorOf<ReturnType<typeof <memo>>> }>('...')` around `provide(<memo>('a'), await use(rt.deps))`
    And the output type-checks
    And a second run changes nothing

  # invalid
  Scenario: a lookup the spec cannot name keeps the gap visible
    Given a flatMap whose lookup has a block body, and a flatMap whose callback does more than read the cache
    When the codemod runs
    Then the op has no `errors` entry for the read
    And tsc still reports `use: error not declared` for it (the gap is shown, not hidden)
    And a second run changes nothing

  # exceptional
  Scenario: a read of a member path cache is left as before and the run does not throw
    Given `Cache.get(caches.a, 'k')` in a generator where `caches` is a parameter
    When the codemod runs
    Then the run reports no write errors and the op has no `errors` entry for the read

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
const MAKE_WITH = 'Cache.makeWith((key: string) => fetchItem(key), { capacity: 4 })';

const GENERATOR_READS = [
  ...HEADER,
  `export const c = Effect.runSync(${MAKE});`,
  `export const d = ${MAKE_WITH}.pipe(Effect.runSync);`,
  'export const main = Effect.gen(function* () {',
  "  const a = yield* Cache.get(c, 'a');",
  "  const b = yield* Cache.get(d, 'b');",
  '  return a + b;',
  '});',
  '',
].join('\n');

const FLAT_MAPS = [
  ...HEADER,
  'export const first = Effect.gen(function* () {',
  `  return yield* Effect.flatMap(${MAKE}, (cache) => Cache.get(cache, 'a'));`,
  '});',
  'export const second = Effect.gen(function* () {',
  `  return yield* Effect.flatMap(${MAKE_WITH}, (cache) => Cache.get(cache, 'b'));`,
  '});',
  'export const third = Effect.gen(function* () {',
  `  return yield* ${MAKE}.pipe(Effect.flatMap((cache) => Cache.get(cache, 'c')));`,
  '});',
  '',
].join('\n');

const RUNTIME_READS = [
  "import { Cache, Context, Effect, Layer, ManagedRuntime } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  "class Db extends Context.Tag('Db')<Db, { readonly get: (key: string) => Effect.Effect<number> }>() {}",
  'const layer = Layer.succeed(Db, { get: () => Effect.succeed(1) });',
  'const rt = ManagedRuntime.make(layer);',
  `export const c = rt.runSync(${MAKE});`,
  "export const out = rt.runPromise(Cache.get(c, 'a'));",
  'export const main = async () => {',
  `  const local = await rt.runPromise(${MAKE_WITH});`,
  "  return await rt.runPromise(Cache.get(local, 'b'));",
  '};',
  '',
].join('\n');

const UNNAMED = [
  ...HEADER,
  'export const block = Effect.gen(function* () {',
  "  return yield* Effect.flatMap(Cache.make({ lookup: (key: string) => { return fetchItem(key); }, capacity: 10 }), (cache) => Cache.get(cache, 'a'));",
  '});',
  'export const more = Effect.gen(function* () {',
  `  return yield* Effect.flatMap(${MAKE}, (cache) => Effect.map(Cache.get(cache, 'b'), (n) => n + 1));`,
  '});',
  '',
].join('\n');

const MEMBER_PATH = [
  ...HEADER,
  'export const main = (caches: { readonly a: unknown }) => Effect.gen(function* () {',
  "  return yield* Cache.get(caches.a, 'k');",
  '});',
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

/** A second run over the migrated file changes nothing. */
async function expectStable(dir: string, file: string, text: string): Promise<void> {
  const again = await codemod(dir, file);
  expect(again.changedFiles).toEqual([]);
  expect(await readFileText(dir, file)).toBe(text);
}

/** The output type-checks (`tsc --noEmit` prints nothing) and a second run changes nothing. */
async function expectCleanAndStable(dir: string, file: string, text: string): Promise<void> {
  const checked = await typecheck(dir);
  expect(checked.output).toBe('');
  expect(checked.code).toBe(0);
  await expectStable(dir, file, text);
}

/** The op declarations of a migrated file: `export const <name> = op...('<name>')`. */
function opLine(text: string, name: string): string {
  const line = text.split('\n').find((row) => row.startsWith(`export const ${name} = op`));
  return line ?? '';
}

const NOT_DECLARED = 'use: error not declared';

describe('codemod over a fallible cache lookup (T-1400)', () => {
  it('[T-1400] a generator reading module caches built by a runner declares the lookup failure and type-checks', async () => {
    const { dir, text } = await migrate('src/gen.ts', GENERATOR_READS);
    expect(opLine(text, 'main')).toContain(
      "op<{ errors: ErrorOf<ReturnType<typeof c>> | ErrorOf<ReturnType<typeof d>>; deps: Deps<ReturnType<typeof c>> & Deps<ReturnType<typeof d>> }>('main')",
    );
    expect(text).toContain("await use(c('a'))");
    expect(text).toContain("await use(d('b'))");
    expect(text).not.toContain("from 'effect'");
    await expectCleanAndStable(dir, 'src/gen.ts', text);
  }, 120_000);

  it('[T-1400] a flatMap over a construction in a generator declares the lookup failure and type-checks', async () => {
    const { dir, text } = await migrate('src/flat.ts', FLAT_MAPS);
    for (const name of ['first', 'second', 'third']) {
      expect(opLine(text, name)).toContain(
        `op<{ errors: ErrorOf<ReturnType<typeof fetchItem>>; deps: Deps<ReturnType<typeof fetchItem>> }>('${name}')`,
      );
    }
    expect(text).toContain("((cache) => cache('a'))(memo(");
    expect(text).not.toContain('flatMap');
    expect(text).not.toContain("from 'effect'");
    await expectCleanAndStable(dir, 'src/flat.ts', text);
  }, 120_000);

  it('[T-1400] the run wrapper of a ManagedRuntime read declares the lookup failure and type-checks', async () => {
    const { dir, text } = await migrate('src/runtime.ts', RUNTIME_READS);
    expect(text).toContain("op<{ errors: ErrorOf<ReturnType<typeof c>> }>('runtime_L7')");
    expect(text).toContain("provide(c('a'), await use(rt.deps))");
    expect(text).toContain("op<{ errors: ErrorOf<ReturnType<typeof local>> }>('runtime_L10')");
    expect(text).toContain("provide(local('b'), await use(rt.deps))");
    expect(text).not.toContain('rt.runPromise');
    await expectCleanAndStable(dir, 'src/runtime.ts', text);
  }, 120_000);

  it('[T-1400] a lookup the spec cannot name keeps the gap visible', async () => {
    const { dir, text } = await migrate('src/unnamed.ts', UNNAMED);
    expect(opLine(text, 'block')).toContain("op('block')");
    expect(opLine(text, 'more')).toContain("op('more')");
    const checked = await typecheck(dir);
    expect(checked.code).not.toBe(0);
    expect(checked.output).toContain(NOT_DECLARED);
    await expectStable(dir, 'src/unnamed.ts', text);
  }, 120_000);

  it('[T-1400] a read of a member path cache is left as before and the run does not throw', async () => {
    const { text, result } = await migrate('src/member.ts', MEMBER_PATH);
    expect(result.errors).toEqual([]);
    expect(text).not.toContain('errors: ErrorOf<ReturnType<typeof caches');
    expect(text).toContain("op('main')");
  }, 120_000);
});
