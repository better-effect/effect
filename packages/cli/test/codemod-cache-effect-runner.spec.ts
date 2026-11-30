/*
Feature: the codemod turns a run cache construction into memo and the output type-checks

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And "type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0

  # valid
  Scenario: a module-level Effect.runSync over Cache.make becomes memo and type-checks
    Given a file with `export const cache = Effect.runSync(Cache.make(...))` read by `Effect.runPromise(Cache.get(cache, 'a'))`
    When the codemod runs
    Then the output has `export const cache = memo(` and no `Effect.runSync` and no `run(memo(`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: an awaited Effect.runPromise over Cache.makeWith in an async function becomes memo and type-checks
    Given an async handler with `const cache = await Effect.runPromise(Cache.makeWith(...))` that returns
      `Effect.runPromise(Cache.get(cache, key))`
    When the codemod runs
    Then the output has `const cache = memo(` and no `run(memo(`
    And the output type-checks
    And a second run changes nothing

  # invalid
  Scenario: Exit runners and a promise that is not awaited are left for the user
    Given a file with `Effect.runSyncExit(Cache.make(...))`, an awaited `Effect.runPromiseExit(Cache.make(...))` and
      `export const pending = Effect.runPromise(Cache.make(...))`
    When the codemod runs
    Then each construction is left as written and no `memo(` is written
    And the residual lists a `migrate-cache` `fallbackCacheShape` site for each
    And a second run changes nothing

  # exceptional
  Scenario: a runner with options is left for the user and the run does not throw
    Given an async function with `await Effect.runPromise(Cache.make(...), { signal })`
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

const MODULE_SYNC = [
  "import { Cache, Effect } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  'export const cache = Effect.runSync(',
  '  Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10 }),',
  ');',
  "export const first = Effect.runPromise(Cache.get(cache, 'a'));",
  '',
].join('\n');

const ASYNC_PROMISE = [
  "import { Cache, Effect } from 'effect';",
  'declare const fetchItem: (id: string) => Effect.Effect<number, Error>;',
  'export const handler = async (key: string) => {',
  '  const cache = await Effect.runPromise(',
  '    Cache.makeWith((id: string) => fetchItem(id), { capacity: 4 }),',
  '  );',
  '  return Effect.runPromise(Cache.get(cache, key));',
  '};',
  '',
].join('\n');

const NOT_THE_CACHE = [
  "import { Cache, Effect } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  'export const exit = Effect.runSyncExit(Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 1 }));',
  'export const later = async () => {',
  '  const settled = await Effect.runPromiseExit(',
  '    Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 2 }),',
  '  );',
  '  return settled;',
  '};',
  'export const pending = Effect.runPromise(Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 3 }));',
  '',
].join('\n');

const WITH_OPTIONS = [
  "import { Cache, Effect } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  'declare const signal: AbortSignal;',
  'export const main = async () => {',
  '  const cache = await Effect.runPromise(',
  '    Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10 }),',
  '    { signal },',
  '  );',
  '  return cache;',
  '};',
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

describe('codemod over an Effect runner around a cache construction (T-1394)', () => {
  it('[T-1394] a module-level Effect.runSync over Cache.make becomes memo and type-checks', async () => {
    const { dir, text } = await migrate('src/sync.ts', MODULE_SYNC);
    expect(text).toContain('export const cache = memo(');
    expect(text).not.toContain('Effect.runSync');
    expect(text).not.toContain('run(memo(');
    const checked = await typecheck(dir);
    expect(checked.output).toBe('');
    expect(checked.code).toBe(0);
    await expectStable(dir, 'src/sync.ts', text);
  }, 120_000);

  it('[T-1394] an awaited Effect.runPromise over Cache.makeWith in an async function becomes memo and type-checks', async () => {
    const { dir, text } = await migrate('src/promise.ts', ASYNC_PROMISE);
    expect(text).toContain('const cache = memo(');
    expect(text).not.toContain('run(memo(');
    const checked = await typecheck(dir);
    expect(checked.output).toBe('');
    expect(checked.code).toBe(0);
    await expectStable(dir, 'src/promise.ts', text);
  }, 120_000);

  it('[T-1394] Exit runners and a promise that is not awaited are left for the user', async () => {
    const { dir, text, result } = await migrate('src/exit.ts', NOT_THE_CACHE);
    expect(text).toContain('Effect.runSyncExit(Cache.make(');
    expect(text).toContain('Effect.runPromiseExit(\n    Cache.make(');
    expect(text).toContain('Effect.runPromise(Cache.make(');
    expect(text).not.toContain('memo(');
    expect(cacheShapeSites(result)).toBe(3);
    await expectStable(dir, 'src/exit.ts', text);
  }, 120_000);

  it('[T-1394] a runner with options is left for the user and the run does not throw', async () => {
    const { text, result } = await migrate('src/options.ts', WITH_OPTIONS);
    expect(text).toContain('Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10 })');
    expect(text).not.toContain('memo(');
    expect(cacheShapeSites(result)).toBe(1);
  }, 120_000);
});
