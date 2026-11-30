/*
Feature: codemod reads a memo built from a lookup without parameters as a call without a key (T-1335, router upgrade T-852 run 2)
  As the migration CLI
  I want `Cache.get(cache, 'active')` over `Cache.makeWith(() => ..., ...)` to come out as `cache()`
  So that the migrated project type-checks (the memo of a key-less factory takes no argument, H7 cache contract)

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And "type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0

  @T-1335 @router:src/targets.ts:133
  Scenario: a cache with a key-less lookup read with a constant key type-checks after the codemod
    Given a file that builds `Cache.makeWith(() => queryRows(), { capacity: 1, timeToLive })` in an `Effect.gen` and returns `Cache.get(cache, 'active')`
    When the codemod runs
    Then the output has `memo(() => queryRows()` and `cache()` and no `cache('active')`
    And the output type-checks
    And a second run changes nothing

  @T-1335
  Scenario: a cache with a keyed lookup still takes its key
    Given a file that builds `Cache.makeWith((id: string) => lookup(id), { capacity: 4 })` and reads `Cache.get(cache, 'a')`
    When the codemod runs
    Then the output has `cache('a')` and `key: (id) => id`
    And the output type-checks

  @T-1335
  Scenario: a call as the key of a key-less lookup is reported, not guessed (exceptional)
    Given a key-less lookup read with `Cache.get(cache, nextKey())`
    When the codemod runs
    Then the read is left as written and the run does not throw

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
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

const KEYLESS = [
  "import { Cache, Duration, Effect, Exit } from 'effect';",
  'declare const queryRows: () => Effect.Effect<readonly string[], Error>;',
  'declare const ttlMs: number;',
  'export const discovery = Effect.gen(function* () {',
  '  const cache = yield* Cache.makeWith(() => queryRows(), {',
  '    capacity: 1,',
  '    timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.millis(ttlMs) : Duration.zero),',
  '  });',
  "  return { activeRows: Cache.get(cache, 'active') };",
  '});',
  '',
].join('\n');

const KEYED = [
  "import { Cache, Effect } from 'effect';",
  'declare const lookup: (id: string) => Effect.Effect<string, Error>;',
  'export const keyed = Effect.gen(function* () {',
  '  const cache = yield* Cache.makeWith((id: string) => lookup(id), { capacity: 4 });',
  "  return { one: Cache.get(cache, 'a') };",
  '});',
  '',
].join('\n');

const CALL_KEY = [
  "import { Cache, Effect } from 'effect';",
  'declare const queryRows: () => Effect.Effect<string, Error>;',
  'declare const nextKey: () => string;',
  'export const odd = Effect.gen(function* () {',
  '  const cache = yield* Cache.makeWith(() => queryRows(), { capacity: 1 });',
  '  return { one: Cache.get(cache, nextKey()) };',
  '});',
  '',
].join('\n');

async function migrate(file: string, source: string): Promise<{ dir: string; text: string }> {
  const dir = await makeProject({ [file]: source, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const plugin = await loadRealPlugin();
  const result = await runCodemod({ cwd: dir, files: [file], plugin }, realPorts);
  expect(result.errors).toEqual([]);
  return { dir, text: await readFileText(dir, file) };
}

async function typecheck(dir: string): Promise<{ code: number; output: string }> {
  const ran = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { code: ran.code, output: ran.stdout + ran.stderr };
}

describe('codemod over a key-less cache lookup', () => {
  it('[T-1335] a cache with a key-less lookup read with a constant key type-checks after the codemod', async () => {
    const { dir, text } = await migrate('src/d.ts', KEYLESS);
    const checked = await typecheck(dir);
    expect(checked.output).toBe('');
    expect(checked.code).toBe(0);
    expect(text).toContain('memo(() => queryRows()');
    expect(text).toContain('cache()');
    expect(text).not.toContain("cache('active')");
    const again = await runCodemod(
      { cwd: dir, files: ['src/d.ts'], plugin: await loadRealPlugin() },
      realPorts,
    );
    expect(again.changedFiles).toEqual([]);
    expect(await readFileText(dir, 'src/d.ts')).toBe(text);
  }, 60_000);

  it('[T-1335] a cache with a keyed lookup still takes its key', async () => {
    const { dir, text } = await migrate('src/k.ts', KEYED);
    expect(text).toContain('key: (id) => id');
    expect(text).toContain("cache('a')");
    const checked = await typecheck(dir);
    expect(checked.output).toBe('');
    expect(checked.code).toBe(0);
  }, 60_000);

  it('[T-1335] a call as the key of a key-less lookup is reported, not guessed (exceptional)', async () => {
    const { text } = await migrate('src/o.ts', CALL_KEY);
    expect(text).toContain('Cache.get(cache, nextKey())');
    expect(text).not.toContain('cache(nextKey())');
  }, 60_000);
});
