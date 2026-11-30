/*
Feature: the codemod leaves no generator behind when every yield sits on a mapped shape (T-1313, router upgrade T-852)
  As the migration CLI
  I want a generator whose yields are a nested service read inside a call, a tag read, a clock read inside an operator and a returned tagged failure to be converted completely
  So that no `yield*`, no `Effect.fn` and no effect import stay in the file because of one unmapped position

  Background:
    Given an in-memory project with one file src/router.ts that imports Clock and Effect from effect
    And the real lint plugin runs through runCodemod with its default hints

  @T-1313 @e2e:router/src/handler.ts:60
  Scenario: one Effect.fn body with all four yield shapes is converted in one run
    Given the body reads a nested service as a call argument, reads a tag as a member object, subtracts the clock from a limit and returns a tagged failure
    When the codemod runs over the file
    Then the run reports no error and the file holds no `yield*` and no `function*`
    And the call argument is `await use(deps.discovery.activeItems)`, the tag read is `deps.routerConfig`, the clock read is `now()` and the failure is `return fail(new Expired(...))`

  @T-1313
  Scenario: a failure written as a call argument is not converted and the generator stays
    Given the body writes `foo(yield* new Expired())`
    When the codemod runs over the file
    Then the generator text stays as written and the run reports no error (a fallback line, not a crash)

  @T-1313
  Scenario: a file with no generator is left alone (exceptional)
    Given the file only declares a constant
    When the codemod runs over the file
    Then the file text does not change

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const ROUTER = [
  "import { Clock, Effect } from 'effect';",
  '',
  "export const attempt = Effect.fn('attempt')(function* (limit: number) {",
  '  const rows = select(yield* (yield* Discovery).activeItems, limit);',
  '  const budget = (yield* RouterConfig).budgetMs - (yield* Clock.currentTimeMillis);',
  '  if (budget < limit) return yield* new Expired({ budget });',
  '  return rows;',
  '});',
  '',
].join('\n');

const CALLED_FAILURE = [
  "import { Effect } from 'effect';",
  '',
  "export const attempt = Effect.fn('attempt')(function* () {",
  '  return foo(yield* new Expired());',
  '});',
  '',
].join('\n');

const PLAIN = ['export const answer = 42;', ''].join('\n');

async function convert(source: string): Promise<{ errors: readonly unknown[]; text: string }> {
  const dir = await makeProject({ 'src/router.ts': source });
  const plugin = await loadRealPlugin();
  const result = await runCodemod({ cwd: dir, files: ['src/router.ts'], plugin }, realPorts);
  return { errors: result.errors, text: await readFileText(dir, 'src/router.ts') };
}

describe('codemod generator yield shapes', () => {
  it('[T-1313] one Effect.fn body with all four yield shapes is converted in one run', async () => {
    const { errors, text } = await convert(ROUTER);
    expect(errors).toEqual([]);
    expect(text).not.toContain('yield*');
    expect(text).not.toContain('function*');
    expect(text).toContain('select(await use(deps.discovery.activeItems), limit)');
    expect(text).toContain('(deps.routerConfig).budgetMs - (now())');
    expect(text).toContain('return fail(new Expired({ budget }))');
  });

  it('[T-1313] a failure written as a call argument is not converted and the generator stays', async () => {
    const { errors, text } = await convert(CALLED_FAILURE);
    expect(errors).toEqual([]);
    expect(text).toContain('foo(yield* new Expired())');
    expect(text).toContain('function*');
  });

  it('[T-1313] a file with no generator is left alone (exceptional)', async () => {
    const { errors, text } = await convert(PLAIN);
    expect(errors).toEqual([]);
    expect(text).toBe(PLAIN);
  });
});
