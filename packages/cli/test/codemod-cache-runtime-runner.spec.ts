/*
# T-1398: the codemod drops a ManagedRuntime run around a cache construction and the output type-checks

Task T-1398 (GAP, found by T-1394). The scenarios are also in the header of `packages/cli/test/codemod-cache-runtime-runner.spec.ts`.

Why: `rt.runPromise(Cache.make(...))` / `rt.runSync(Cache.make(...))` came out as `run(op(...)(... provide(memo(...), ...)))`, which does not type-check. A construction only allocates the cache, and `memo` takes its lookup's dependencies at the read, so the runtime's layers reach the lookup through the read (`provide(c('a'), await use(rt.deps))`). The end result of the full multi-pass codemod must be valid code.

```gherkin
Feature: the codemod turns a runtime cache construction into memo and the output type-checks

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And a service `Db`, a layer for it and `const rt = ManagedRuntime.make(layer)`
    And "type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0

  # valid
  Scenario: a module-level rt.runSync over Cache.make with a lookup that reads Db becomes memo and type-checks
    Given a file with `export const c = rt.runSync(Cache.make(...))` whose lookup is an `Effect.gen` reading `Db`, read by `rt.runPromise(Cache.get(c, 'a'))`
    When the codemod runs
    Then the output has `export const c = memo(` and no `rt.runSync`, no `run(memo(` and no `provide(memo(`
    And the read provides the runtime deps: `provide(c('a'), await use(rt.deps))`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: an awaited rt.runPromise over Cache.make in an async function becomes memo and type-checks
    Given an async function with `const c = await rt.runPromise(Cache.make(...))` that returns `rt.runPromise(Cache.get(c, 'a'))`
    When the codemod runs
    Then the output has `const c = memo(` and no `run(memo(` and no `provide(memo(`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: rt.runSync over Cache.makeWith becomes memo and type-checks
    Given `export const c = rt.runSync(Cache.makeWith(...))` read by `rt.runPromise(Cache.get(c, 'a'))`
    When the codemod runs
    Then the output has `export const c = memo(`, type-checks, and a second run changes nothing

  # invalid
  Scenario: Exit runs, a promise that is not awaited and a runner with options are left for the user
    Given `rt.runPromiseExit(Cache.make(...))`, `export const pending = rt.runPromise(Cache.make(...))` and an awaited `rt.runPromise(Cache.make(...), { signal })`
    When the codemod runs
    Then each construction is left as written and no `memo(` is written
    And the residual lists a `migrate-cache` `fallbackCacheShape` site for each
    And the run reports no write errors and a second run changes nothing

  # exceptional
  Scenario: a runner of a runtime the file does not declare is left for the user
    Given `declare const rt: ManagedRuntime.ManagedRuntime<Db, never>` and `rt.runSync(Cache.make(...))`
    When the codemod runs
    Then the construction is left as written, the residual lists a `migrate-cache` `fallbackCacheShape` site, no `memo(` is written, and a second run changes nothing
```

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

const IMPORTS = "import { Cache, Context, Effect, Layer, ManagedRuntime } from 'effect';";
const DB =
  "class Db extends Context.Tag('Db')<Db, { readonly get: (key: string) => Effect.Effect<number> }>() {}";
const RUNTIME = [
  'const layer = Layer.succeed(Db, { get: () => Effect.succeed(1) });',
  'const rt = ManagedRuntime.make(layer);',
];
const READS_DB = 'Effect.gen(function* () { const db = yield* Db; return yield* db.get(key); })';

/** A module: the imports, the service, the runtime, then `rows`. */
const moduleOf = (...rows: string[]): string => [IMPORTS, DB, ...RUNTIME, ...rows, ''].join('\n');

const MODULE_SYNC = moduleOf(
  `export const c = rt.runSync(Cache.make({ lookup: (key: string) => ${READS_DB}, capacity: 10 }));`,
  "export const first = rt.runPromise(Cache.get(c, 'a'));",
);

const ASYNC_PROMISE = moduleOf(
  'export const main = async () => {',
  `  const c = await rt.runPromise(Cache.make({ lookup: (key: string) => ${READS_DB}, capacity: 4 }));`,
  "  return rt.runPromise(Cache.get(c, 'a'));",
  '};',
);

const MAKE_WITH = moduleOf(
  `export const c = rt.runSync(Cache.makeWith((key: string) => ${READS_DB}, { capacity: 4 }));`,
  "export const first = rt.runPromise(Cache.get(c, 'a'));",
);

const NOT_THE_CACHE = moduleOf(
  `export const exit = rt.runPromiseExit(Cache.make({ lookup: (key: string) => ${READS_DB}, capacity: 1 }));`,
  `export const pending = rt.runPromise(Cache.make({ lookup: (key: string) => ${READS_DB}, capacity: 2 }));`,
  'declare const signal: AbortSignal;',
  'export const main = async () => {',
  `  const c = await rt.runPromise(Cache.make({ lookup: (key: string) => ${READS_DB}, capacity: 3 }), { signal });`,
  '  return c;',
  '};',
  'export const other = rt.runPromise(Effect.succeed(1));',
);

const UNKNOWN_RUNTIME = [
  IMPORTS,
  DB,
  'declare const rt: ManagedRuntime.ManagedRuntime<Db, never>;',
  `export const c = rt.runSync(Cache.make({ lookup: (key: string) => ${READS_DB}, capacity: 10 }));`,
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

/** The `migrate-cache` `fallbackCacheShape` sites the run left for the user. */
function cacheShapeSites(result: CodemodResult): number {
  return result.residual.filter(
    (site) => site.rule === 'migrate-cache' && site.messageId === 'fallbackCacheShape',
  ).length;
}

/** The migrated output of a runtime run over a construction has no runner, no `run(memo(` and no `provide(memo(`. */
function expectMemoWithoutRunner(text: string, declaration: string): void {
  expect(text).toContain(declaration);
  expect(text).not.toContain('rt.runSync');
  expect(text).not.toContain('rt.runPromise(Cache');
  expect(text).not.toContain('run(memo(');
  expect(text).not.toContain('provide(memo(');
}

/** The output type-checks (`tsc --noEmit` prints nothing) and a second run changes nothing. */
async function expectValidAndStable(dir: string, file: string, text: string): Promise<void> {
  const checked = await typecheck(dir);
  expect(checked.output).toBe('');
  expect(checked.code).toBe(0);
  await expectStable(dir, file, text);
}

describe('codemod over a ManagedRuntime run around a cache construction (T-1398)', () => {
  it('[T-1398] a module-level rt.runSync over Cache.make with a lookup that reads a service becomes memo and type-checks', async () => {
    const { dir, text } = await migrate('src/sync.ts', MODULE_SYNC);
    expectMemoWithoutRunner(text, 'export const c = memo(');
    expect(text).toContain("provide(c('a'), await use(rt.deps))");
    await expectValidAndStable(dir, 'src/sync.ts', text);
  }, 120_000);

  it('[T-1398] an awaited rt.runPromise over Cache.make in an async function becomes memo and type-checks', async () => {
    const { dir, text } = await migrate('src/promise.ts', ASYNC_PROMISE);
    expectMemoWithoutRunner(text, 'const c = memo(');
    await expectValidAndStable(dir, 'src/promise.ts', text);
  }, 120_000);

  it('[T-1398] rt.runSync over Cache.makeWith becomes memo and type-checks', async () => {
    const { dir, text } = await migrate('src/make-with.ts', MAKE_WITH);
    expectMemoWithoutRunner(text, 'export const c = memo(');
    await expectValidAndStable(dir, 'src/make-with.ts', text);
  }, 120_000);

  it('[T-1398] Exit runs, a promise that is not awaited and a runner with options are left for the user', async () => {
    const { dir, text, result } = await migrate('src/exit.ts', NOT_THE_CACHE);
    expect(text).toContain('rt.runPromiseExit(Cache.make(');
    expect(text).toContain('export const pending = rt.runPromise(Cache.make(');
    expect(text).toContain('await rt.runPromise(Cache.make(');
    expect(text).not.toContain('memo(');
    expect(cacheShapeSites(result)).toBe(3);
    await expectStable(dir, 'src/exit.ts', text);
  }, 120_000);

  it('[T-1398] a runner of a runtime the file does not declare is left for the user', async () => {
    const { dir, text, result } = await migrate('src/unknown.ts', UNKNOWN_RUNTIME);
    expect(text).toContain('rt.runSync(Cache.make(');
    expect(text).not.toContain('memo(');
    expect(cacheShapeSites(result)).toBe(1);
    await expectStable(dir, 'src/unknown.ts', text);
  }, 120_000);
});
